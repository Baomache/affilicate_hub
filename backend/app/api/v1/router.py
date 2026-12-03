from fastapi import APIRouter

from app.modules.analytics.router import router as analytics_router
from app.modules.billing.router import router as billing_router
from app.modules.links.router import router as links_router
from app.modules.shopee.router import router as shopee_router
from app.modules.users.router import router as users_router

api_router = APIRouter()
api_router.include_router(users_router)
api_router.include_router(billing_router)
api_router.include_router(shopee_router)
api_router.include_router(links_router)
api_router.include_router(analytics_router)
