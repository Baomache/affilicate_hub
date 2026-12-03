import hmac
from urllib.parse import urlencode

from app.core.config import settings


class SePayClient:
    """Helper for generating VietQR payment URLs and authenticating SePay webhooks."""

    @staticmethod
    def build_vietqr_url(amount_vnd: int, transfer_content: str) -> str:
        params = urlencode(
            {
                "amount": amount_vnd,
                "addInfo": transfer_content,
                "accountName": settings.VIETQR_ACCOUNT_NAME,
            }
        )
        return (
            f"https://img.vietqr.io/image/"
            f"{settings.VIETQR_BANK_BIN}-{settings.VIETQR_ACCOUNT_NUMBER}-"
            f"{settings.VIETQR_TEMPLATE}.png?{params}"
        )

    @staticmethod
    def verify_webhook_auth(authorization_header: str | None) -> bool:
        """Validate SePay `Authorization: Apikey <secret>` header in constant time."""
        if not settings.SEPAY_WEBHOOK_SECRET or not authorization_header:
            return False
        prefix = "Apikey "
        if not authorization_header.startswith(prefix):
            return False
        provided = authorization_header.removeprefix(prefix).strip()
        return hmac.compare_digest(provided, settings.SEPAY_WEBHOOK_SECRET)
