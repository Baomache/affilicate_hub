from fastapi import APIRouter, Depends, status
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.redis import get_redis
from app.modules.auth.dependencies import get_current_user
from app.modules.links.models import ShortLink
from app.modules.links.schemas import ShortLinkCreate, ShortLinkRead
from app.modules.links.service import LinksService
from app.modules.users.models import User

router = APIRouter(prefix="/links", tags=["Links & LiveTags"])


@router.get("", response_model=list[ShortLinkRead])
async def list_my_links(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ShortLink]:
    """List affiliate short links owned by the authenticated user."""
    return await LinksService(db).list_user_links(current_user.id)


@router.post("", response_model=ShortLinkRead, status_code=status.HTTP_201_CREATED)
async def create_short_link(
    payload: ShortLinkCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    redis: Redis = Depends(get_redis),
) -> ShortLink:
    """Create a tracked affiliate short link and warm Redis redirect cache."""
    return await LinksService(db, redis).create_short_link(current_user.id, payload)
