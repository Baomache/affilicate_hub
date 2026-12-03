import uuid
from datetime import UTC, datetime
from typing import TYPE_CHECKING

from sqlalchemy import DateTime, Integer, String, func, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

if TYPE_CHECKING:
    from app.models.live import LiveSession
    from app.models.shopee_account import ShopeeAccount
    from app.models.short_link import ShortLink
    from app.models.tool_usage_log import ToolUsageLog
    from app.models.transaction import Transaction


class User(Base):
    """Platform user account supporting email/password and Google OAuth."""

    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    email: Mapped[str] = mapped_column(
        String(255),
        unique=True,
        index=True,
        nullable=False,
    )
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    password_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)
    points_balance: Mapped[int] = mapped_column(
        Integer,
        default=10000,
        server_default=text("10000"),
        nullable=False,
    )
    vip_expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    transactions: Mapped[list["Transaction"]] = relationship(
        back_populates="user",
        cascade="all, delete-orphan",
    )
    short_links: Mapped[list["ShortLink"]] = relationship(
        back_populates="user",
        cascade="all, delete-orphan",
    )
    shopee_accounts: Mapped[list["ShopeeAccount"]] = relationship(
        back_populates="user",
        cascade="all, delete-orphan",
    )
    tool_usage_logs: Mapped[list["ToolUsageLog"]] = relationship(
        back_populates="user",
        cascade="all, delete-orphan",
    )
    live_sessions: Mapped[list["LiveSession"]] = relationship(
        back_populates="user",
        cascade="all, delete-orphan",
    )

    @property
    def is_vip(self) -> bool:
        """Return True if user holds an active (unexpired) VIP subscription."""
        if self.vip_expires_at is None:
            return False
        expires_at = (
            self.vip_expires_at.replace(tzinfo=UTC)
            if self.vip_expires_at.tzinfo is None
            else self.vip_expires_at
        )
        return expires_at > datetime.now(UTC)
