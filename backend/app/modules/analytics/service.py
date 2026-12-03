import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.analytics.repository import AnalyticsRepository
from app.modules.analytics.schemas import AnalyticsOverviewResponse


class AnalyticsService:
    def __init__(self, session: AsyncSession) -> None:
        self._repo = AnalyticsRepository(session)

    async def get_overview(self, user_id: uuid.UUID) -> AnalyticsOverviewResponse:
        clicks = await self._repo.count_user_clicks(user_id)
        return AnalyticsOverviewResponse(
            total_clicks=clicks,
            total_orders=0,
            estimated_commission_vnd=0.0,
        )
