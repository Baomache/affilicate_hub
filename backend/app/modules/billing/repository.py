import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.billing.models import Wallet, WalletTransaction


class BillingRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_wallet_by_user(self, user_id: uuid.UUID) -> Wallet | None:
        stmt = select(Wallet).where(Wallet.user_id == user_id)
        return await self._session.scalar(stmt)

    async def create_wallet(self, user_id: uuid.UUID) -> Wallet:
        wallet = Wallet(user_id=user_id)
        self._session.add(wallet)
        await self._session.flush()
        await self._session.refresh(wallet)
        return wallet

    async def get_transaction_by_reference(self, reference_code: str) -> WalletTransaction | None:
        stmt = select(WalletTransaction).where(WalletTransaction.reference_code == reference_code)
        return await self._session.scalar(stmt)

    async def add_transaction(self, tx: WalletTransaction) -> WalletTransaction:
        self._session.add(tx)
        await self._session.flush()
        return tx
