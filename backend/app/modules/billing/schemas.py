import uuid
from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field


class WalletRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    balance_vnd: Decimal
    plan_tier: str
    updated_at: datetime


class TopUpRequest(BaseModel):
    amount_vnd: int = Field(ge=10_000, le=100_000_000)


class VietQRTopUpResponse(BaseModel):
    qr_url: str
    bank_bin: str
    account_number: str
    account_name: str
    amount_vnd: int
    transfer_content: str


class SePayWebhookPayload(BaseModel):
    id: int
    gateway: str
    transactionDate: str
    accountNumber: str
    code: str | None = None
    content: str
    transferType: str
    transferAmount: Decimal
    referenceCode: str | None = None
