import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr


class UserRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: EmailStr
    full_name: str
    points_balance: int
    vip_expires_at: datetime | None = None
    is_vip: bool
    created_at: datetime


class UserUpdate(BaseModel):
    full_name: str | None = None
