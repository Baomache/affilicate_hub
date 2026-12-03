import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.links.models import ShortLink


class LinksRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_by_slug(self, slug: str) -> ShortLink | None:
        stmt = select(ShortLink).where(ShortLink.slug == slug)
        return await self._session.scalar(stmt)

    async def list_by_user(self, user_id: uuid.UUID, limit: int = 50) -> list[ShortLink]:
        stmt = (
            select(ShortLink)
            .where(ShortLink.user_id == user_id)
            .order_by(ShortLink.created_at.desc())
            .limit(limit)
        )
        return list(await self._session.scalars(stmt))

    async def create(self, link: ShortLink) -> ShortLink:
        self._session.add(link)
        await self._session.flush()
        await self._session.refresh(link)
        return link
