import secrets
import uuid

from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError
from app.models.short_link import ShortLink
from app.modules.links.repository import LinksRepository
from app.modules.links.schemas import ShortLinkCreate


class LinksService:
    def __init__(self, session: AsyncSession, redis: Redis | None = None) -> None:
        self._repo = LinksRepository(session)
        self._redis = redis

    async def create_short_link(self, user_id: uuid.UUID, payload: ShortLinkCreate) -> ShortLink:
        slug = payload.custom_slug or secrets.token_urlsafe(6)
        if await self._repo.get_by_slug(slug):
            raise ConflictError("Slug already exists")

        original = str(payload.original_url)
        affiliate = str(payload.affiliate_url or payload.original_url)
        link = ShortLink(
            user_id=user_id,
            slug=slug,
            original_url=original,
            affiliate_url=affiliate,
            sub_id=payload.sub_id,
        )
        created = await self._repo.create(link)
        if self._redis is not None:
            await self._redis.set(f"shortlink:{created.slug}", created.affiliate_url, ex=3600)
        return created

    async def list_user_links(self, user_id: uuid.UUID) -> list[ShortLink]:
        return await self._repo.list_by_user(user_id)

    async def resolve_slug(self, slug: str) -> str:
        if self._redis is not None:
            cached = await self._redis.get(f"shortlink:{slug}")
            if cached:
                await self._redis.incr(f"shortlink:clicks:{slug}")
                return cached

        link = await self._repo.get_by_slug(slug)
        if not link:
            raise NotFoundError("Short link not found")
        if self._redis is not None:
            await self._redis.set(f"shortlink:{slug}", link.affiliate_url, ex=3600)
            await self._redis.incr(f"shortlink:clicks:{slug}")
        return link.affiliate_url
