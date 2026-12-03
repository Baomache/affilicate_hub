from app.routers.auth import get_current_user, require_vip
from app.routers.auth import router as auth_router
from app.routers.live import router as live_router
from app.routers.payment import router as payment_router
from app.routers.tools import redirect_router as shortlink_redirect_router
from app.routers.tools import router as tools_router
from app.routers.video import router as video_router

__all__ = [
    "auth_router",
    "get_current_user",
    "live_router",
    "payment_router",
    "require_vip",
    "shortlink_redirect_router",
    "tools_router",
    "video_router",
]
