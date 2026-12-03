import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, HttpUrl


class ShortLinkCreate(BaseModel):
    original_url: HttpUrl
    affiliate_url: HttpUrl | None = None
    custom_slug: str | None = Field(default=None, min_length=3, max_length=64)
    sub_id: str | None = Field(default=None, max_length=128)


class ShortLinkRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    slug: str
    original_url: str
    affiliate_url: str
    sub_id: str | None = None
    clicks_count: int
    created_at: datetime
