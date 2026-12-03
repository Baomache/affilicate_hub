import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.exceptions import UnauthorizedError
from app.modules.billing.models import Wallet, WalletTransaction
from app.modules.billing.repository import BillingRepository
from app.modules.billing.schemas import SePayWebhookPayload, VietQRTopUpResponse
from app.modules.billing.sepay_client import SePayClient


class BillingService:
    def __init__(self, session: AsyncSession) -> None:
        self._repo = BillingRepository(session)

    async def get_or_create_wallet(self, user_id: uuid.UUID) -> Wallet:
        wallet = await self._repo.get_wallet_by_user(user_id)
        if not wallet:
            wallet = await self._repo.create_wallet(user_id)
        return wallet

    def generate_topup_qr(self, user_id: uuid.UUID, amount_vnd: int) -> VietQRTopUpResponse:
        short_uid = str(user_id).replace("-", "")[:8].upper()
        transfer_content = f"AHUB{short_uid}"
        qr_url = SePayClient.build_vietqr_url(amount_vnd, transfer_content)
        return VietQRTopUpResponse(
            qr_url=qr_url,
            bank_bin=settings.VIETQR_BANK_BIN,
            account_number=settings.VIETQR_ACCOUNT_NUMBER,
            account_name=settings.VIETQR_ACCOUNT_NAME,
            amount_vnd=amount_vnd,
            transfer_content=transfer_content,
        )

    async def handle_sepay_webhook(
        self,
        payload: SePayWebhookPayload,
        authorization_header: str | None,
    ) -> dict[str, str]:
        if not SePayClient.verify_webhook_auth(authorization_header):
            raise UnauthorizedError("Invalid SePay webhook secret")

        ref = payload.referenceCode or f"SEPAY-{payload.id}"
        if await self._repo.get_transaction_by_reference(ref):
            return {"status": "ignored", "reason": "duplicate_reference"}

        # NOTE: Full user matching by transfer content code (e.g. AHUB<UID>) goes here
        _ = WalletTransaction  # placeholder for credit ledger write once user matched
        return {"status": "processed", "reference": ref}
