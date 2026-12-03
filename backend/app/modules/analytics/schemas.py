from pydantic import BaseModel


class AnalyticsOverviewResponse(BaseModel):
    total_clicks: int
    total_orders: int
    estimated_commission_vnd: float
