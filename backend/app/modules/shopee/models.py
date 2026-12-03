import uuid
from decimal import Decimal

from sqlalchemy import ForeignKey, Numeric, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, TimestampMixin


class ShopeeCredential(Base, TimestampMixin):
    """Per-creator Shopee Affiliate API credentials (optional override of hub key)."""

    __tablename__ = "shopee_credentials"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
    )
    app_id: Mapped[str] = mapped_column(String(64), nullable=False)
    encrypted_secret: Mapped[str] = mapped_column(String(512), nullable=False)


class ShopeeOrder(Base, TimestampMixin):
    """Synced Shopee Affiliate conversion order for commission attribution."""

    __tablename__ = "shopee_orders"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    order_sn: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    sub_id: Mapped[str | None] = mapped_column(String(128), index=True)
    order_status: Mapped[str] = mapped_column(String(32), nullable=False)
    estimated_commission_vnd: Mapped[Decimal] = mapped_column(
        Numeric(14, 2),
        default=Decimal("0.00"),
        nullable=False,
    )
