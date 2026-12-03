import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.analytics.models import ClickLog
from app.modules.links.models import ShortLink


class AnalyticsRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def count_user_clicks(self, user_id: uuid.UUID) -> int:
        stmt = (
            select(func.count(ClickLog.id))
            .join(ShortLink, ShortLink.id == ClickLog.short_link_id)
            .where(ShortLink.user_id == user_id)
        )
        return int((await self._session.scalar(stmt)) or 0)
