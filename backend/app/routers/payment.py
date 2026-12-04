import hmac
import re
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any, Literal
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, Request, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.exceptions import AppError, NotFoundError, UnauthorizedError
from app.models.transaction import Transaction, TransactionStatus
from app.models.user import User
from app.routers.auth import get_current_user

router = APIRouter(prefix="/api/payment", tags=["Payment"])

PackageType = Literal["VIP_1M", "VIP_1Y", "POINTS_50K"]
PAYMENT_CODE_PATTERN = re.compile(r"(?<![A-Z0-9])(AFF[A-Z0-9]{4,12})(?![A-Z0-9])", re.IGNORECASE)


@dataclass(frozen=True, slots=True)
class PackagePlan:
    code: PackageType
    name: str
    amount_vnd: int
    vip_days: int = 0
    points: int = 0


PAYMENT_PACKAGES: dict[str, PackagePlan] = {
    "VIP_1M": PackagePlan(
        code="VIP_1M",
        name="Gói VIP 1 Tháng",
        amount_vnd=29_000,
        vip_days=30,
    ),
    "VIP_1Y": PackagePlan(
        code="VIP_1Y",
        name="Gói VIP 1 Năm",
        amount_vnd=329_000,
        vip_days=365,
    ),
    "POINTS_50K": PackagePlan(
        code="POINTS_50K",
        name="Gói 50.000 Điểm",
        amount_vnd=50_000,
        points=50_000,
    ),
}


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------


class CreateOrderRequest(BaseModel):
    package_type: PackageType


class CreateOrderResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    payment_code: str
    package_type: PackageType
    package_name: str
    amount_vnd: int
    status: TransactionStatus
    qr_url: str
    bank_id: str
    account_number: str
    account_name: str
    transfer_content: str
    created_at: datetime


class PaymentStatusResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    payment_code: str
    package_type: str
    amount_vnd: int
    status: TransactionStatus
    created_at: datetime


# ---------------------------------------------------------------------------
# Internal Helpers
# ---------------------------------------------------------------------------


def _build_vietqr_url(amount_vnd: int, payment_code: str) -> tuple[str, str, str]:
    bank_id = settings.VIETQR_BANK_BIN.strip()
    account_no = settings.VIETQR_ACCOUNT_NUMBER.strip()
    if not bank_id or not account_no:
        raise AppError(
            "VietQR bank configuration is missing",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code="VIETQR_UNCONFIGURED",
        )

    query: dict[str, str | int] = {
        "amount": amount_vnd,
        "addInfo": payment_code,
    }
    if settings.VIETQR_ACCOUNT_NAME.strip():
        query["accountName"] = settings.VIETQR_ACCOUNT_NAME.strip()

    url = (
        f"https://img.vietqr.io/image/{bank_id}-{account_no}-compact2.png"
        f"?{urlencode(query)}"
    )
    return url, bank_id, account_no


async def _generate_unique_payment_code(db: AsyncSession) -> str:
    for _ in range(10):
        candidate = f"AFF{secrets.randbelow(90000) + 10000}"
        exists = await db.scalar(
            select(Transaction.id).where(Transaction.payment_code == candidate)
        )
        if not exists:
            return candidate
    raise AppError(
        "Failed to allocate unique payment code",
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        code="PAYMENT_CODE_GENERATION_FAILED",
    )


def _extract_webhook_api_key(request: Request) -> str | None:
    """Extract API Key from SePay (`Authorization: Apikey ...`) or Casso (`Secure-Token`)."""
    auth_header = request.headers.get("authorization")
    if auth_header:
        parts = auth_header.strip().split(None, 1)
        if len(parts) == 2 and parts[0].lower() in ("apikey", "bearer"):
            return parts[1].strip()
        return auth_header.strip()

    for header_name in ("secure-token", "x-api-key"):
        value = request.headers.get(header_name)
        if value:
            return value.strip()

    return None


def _verify_webhook_secret(request: Request) -> None:
    expected = settings.SEPAY_WEBHOOK_SECRET.strip()
    provided = _extract_webhook_api_key(request)
    if not expected or not provided or not hmac.compare_digest(provided, expected):
        raise UnauthorizedError("Invalid payment webhook API key")


def _parse_webhook_items(payload: Any) -> list[tuple[str, int]]:
    """Normalize SePay (single object) and Casso (`data` array) payloads into (text, amount)."""
    if not isinstance(payload, dict):
        return []

    raw_items: list[dict[str, Any]]
    if isinstance(payload.get("data"), list):
        raw_items = [item for item in payload["data"] if isinstance(item, dict)]
    elif isinstance(payload.get("data"), dict):
        raw_items = [payload["data"]]
    else:
        raw_items = [payload]

    normalized: list[tuple[str, int]] = []
    for item in raw_items:
        transfer_type = str(item.get("transferType", "in")).lower()
        if transfer_type and transfer_type != "in":
            continue

        raw_amount = item.get("transferAmount") if "transferAmount" in item else item.get("amount")
        try:
            amount_int = int(float(raw_amount))  # handles int, float, or numeric strings
        except (TypeError, ValueError):
            continue

        if amount_int <= 0:
            continue

        content = str(item.get("content") or item.get("description") or "")
        normalized.append((content, amount_int))

    return normalized


def _extract_payment_code(content: str) -> str | None:
    match = PAYMENT_CODE_PATTERN.search(content)
    return match.group(1).upper() if match else None


def _apply_package_benefits(user: User, plan: PackagePlan) -> None:
    if plan.vip_days > 0:
        now = datetime.now(UTC)
        current_expiry = user.vip_expires_at
        if current_expiry is not None:
            if current_expiry.tzinfo is None:
                current_expiry = current_expiry.replace(tzinfo=UTC)
            base_dt = current_expiry if current_expiry > now else now
        else:
            base_dt = now
        user.vip_expires_at = base_dt + timedelta(days=plan.vip_days)

    if plan.points > 0:
        user.points_balance += plan.points


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------


@router.post(
    "/create-order",
    response_model=CreateOrderResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_order(
    payload: CreateOrderRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CreateOrderResponse:
    """Create a PENDING VietQR payment order and return QR image URL."""
    plan = PAYMENT_PACKAGES[payload.package_type]
    payment_code = await _generate_unique_payment_code(db)
    qr_url, bank_id, account_no = _build_vietqr_url(plan.amount_vnd, payment_code)

    tx = Transaction(
        user_id=current_user.id,
        payment_code=payment_code,
        amount_vnd=plan.amount_vnd,
        package_type=plan.code,
        status=TransactionStatus.PENDING,
    )
    db.add(tx)
    await db.flush()
    await db.refresh(tx)

    return CreateOrderResponse(
        payment_code=tx.payment_code,
        package_type=plan.code,
        package_name=plan.name,
        amount_vnd=tx.amount_vnd,
        status=tx.status,
        qr_url=qr_url,
        bank_id=bank_id,
        account_number=account_no,
        account_name=settings.VIETQR_ACCOUNT_NAME,
        transfer_content=tx.payment_code,
        created_at=tx.created_at,
    )


@router.post("/webhook")
async def payment_webhook(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Handle SePay/Casso transfer notifications atomically and idempotently."""
    _verify_webhook_secret(request)

    try:
        raw_payload = await request.json()
    except Exception as exc:
        raise AppError("Invalid JSON webhook payload") from exc

    events = _parse_webhook_items(raw_payload)
    if not events:
        return {"success": True, "processed": 0, "results": []}

    results: list[dict[str, str]] = []
    processed_count = 0

    for content, amount_vnd in events:
        payment_code = _extract_payment_code(content)
        if not payment_code:
            results.append({"status": "ignored", "reason": "payment_code_not_found"})
            continue

        tx = await db.scalar(
            select(Transaction)
            .where(Transaction.payment_code == payment_code)
            .with_for_update()
        )
        if tx is None:
            results.append(
                {
                    "payment_code": payment_code,
                    "status": "ignored",
                    "reason": "transaction_not_found",
                }
            )
            continue

        if tx.status == TransactionStatus.PAID:
            results.append(
                {
                    "payment_code": payment_code,
                    "status": "already_paid",
                }
            )
            continue

        if tx.status != TransactionStatus.PENDING:
            results.append(
                {
                    "payment_code": payment_code,
                    "status": "ignored",
                    "reason": f"invalid_status_{tx.status.value.lower()}",
                }
            )
            continue

        if amount_vnd != tx.amount_vnd:
            results.append(
                {
                    "payment_code": payment_code,
                    "status": "ignored",
                    "reason": "amount_mismatch",
                }
            )
            continue

        plan = PAYMENT_PACKAGES.get(tx.package_type)
        if plan is None:
            results.append(
                {
                    "payment_code": payment_code,
                    "status": "ignored",
                    "reason": "unknown_package",
                }
            )
            continue

        user = await db.scalar(
            select(User).where(User.id == tx.user_id).with_for_update()
        )
        if user is None:
            results.append(
                {
                    "payment_code": payment_code,
                    "status": "ignored",
                    "reason": "user_not_found",
                }
            )
            continue

        tx.status = TransactionStatus.PAID
        _apply_package_benefits(user, plan)
        processed_count += 1
        results.append({"payment_code": payment_code, "status": "paid"})

    return {
        "success": True,
        "processed": processed_count,
        "results": results,
    }


@router.get("/status/{payment_code}", response_model=PaymentStatusResponse)
async def get_payment_status(
    payment_code: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PaymentStatusResponse:
    """Return current status of an order owned by the authenticated user."""
    normalized_code = payment_code.strip().upper()
    tx = await db.scalar(
        select(Transaction).where(
            Transaction.payment_code == normalized_code,
            Transaction.user_id == current_user.id,
        )
    )
    if tx is None:
        raise NotFoundError("Payment order not found")

    return PaymentStatusResponse.model_validate(tx)
