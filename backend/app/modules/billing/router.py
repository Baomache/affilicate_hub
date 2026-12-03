from fastapi import APIRouter, Depends, Header
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.modules.auth.dependencies import get_current_user
from app.modules.billing.models import Wallet
from app.modules.billing.schemas import (
    SePayWebhookPayload,
    TopUpRequest,
    VietQRTopUpResponse,
    WalletRead,
)
from app.modules.billing.service import BillingService
from app.modules.users.models import User

router = APIRouter(prefix="/billing", tags=["Billing"])


@router.get("/wallet", response_model=WalletRead)
async def get_my_wallet(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Wallet:
    """Get or initialize the current user's wallet."""
    return await BillingService(db).get_or_create_wallet(current_user.id)


@router.post("/topup/vietqr", response_model=VietQRTopUpResponse)
async def create_vietqr_topup(
    payload: TopUpRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> VietQRTopUpResponse:
    """Generate a VietQR code payload for instant SePay bank transfer top-up."""
    return BillingService(db).generate_topup_qr(current_user.id, payload.amount_vnd)


@router.post("/webhooks/sepay")
async def sepay_webhook(
    payload: SePayWebhookPayload,
    authorization: str | None = Header(default=None),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Receive and verify SePay bank transfer notifications."""
    return await BillingService(db).handle_sepay_webhook(payload, authorization)
