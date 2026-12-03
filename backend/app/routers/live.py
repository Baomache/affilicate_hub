import uuid
from datetime import datetime
from typing import Literal
from urllib.parse import unquote, urlparse

from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel, ConfigDict, Field, HttpUrl
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.database import get_db
from app.core.exceptions import AppError, NotFoundError
from app.models.live import LiveCartItem, LiveSession
from app.models.user import User
from app.routers.auth import get_current_user, require_vip
from app.routers.tools import extract_shopee_ids, strip_tracking_params

router = APIRouter(prefix="/api/live", tags=["Live Tools"])


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------


class LiveCartItemRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    session_id: uuid.UUID
    product_name: str
    product_url: str
    affiliate_url: str
    shop_id: str | None = None
    item_id: str | None = None
    sale_price_note: str | None = None
    gift_note: str | None = None
    sort_order: int
    created_at: datetime


class LiveSessionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    platform: str
    notes: str | None = None
    is_active: bool
    created_at: datetime
    items: list[LiveCartItemRead] = []


class CreateLiveSessionRequest(BaseModel):
    title: str = Field(min_length=2, max_length=180)
    platform: Literal["shopee", "tiktok"] = "shopee"
    notes: str | None = Field(default=None, max_length=500)
    is_active: bool = True


class UpdateLiveSessionRequest(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=180)
    notes: str | None = Field(default=None, max_length=500)
    is_active: bool | None = None


class LiveItemInput(BaseModel):
    product_name: str | None = Field(default=None, max_length=255)
    product_url: HttpUrl
    affiliate_url: HttpUrl | None = None
    sale_price_note: str | None = Field(default=None, max_length=255)
    gift_note: str | None = Field(default=None, max_length=255)


class CreateLiveItemsRequest(BaseModel):
    session_id: uuid.UUID | None = None
    items: list[LiveItemInput] = []
    urls: list[HttpUrl] = []
    default_sale_price_note: str | None = Field(default=None, max_length=255)
    default_gift_note: str | None = Field(default=None, max_length=255)


class UpdateLiveItemRequest(BaseModel):
    product_name: str | None = Field(default=None, min_length=1, max_length=255)
    affiliate_url: HttpUrl | None = None
    sale_price_note: str | None = Field(default=None, max_length=255)
    gift_note: str | None = Field(default=None, max_length=255)
    sort_order: int | None = Field(default=None, ge=0)


class ReorderLiveItemsRequest(BaseModel):
    session_id: uuid.UUID
    ordered_item_ids: list[uuid.UUID] = Field(min_length=1)


class LiveScriptRequest(BaseModel):
    product_name: str = Field(min_length=2, max_length=200)
    original_price_vnd: int = Field(gt=0, le=1_000_000_000)
    sale_price_vnd: int = Field(gt=0, le=1_000_000_000)
    voucher_count: int = Field(ge=1, le=100_000)


class ScriptSegment(BaseModel):
    timeframe: str
    stage: str
    lines: str


class LiveScriptResponse(BaseModel):
    product_name: str
    discount_percent: int
    savings_vnd: int
    segments: list[ScriptSegment]
    full_script: str
    pinned_comments: list[str]


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _derive_product_name(raw_url: str, item_id: int | None) -> str:
    parsed = urlparse(raw_url)
    path = unquote(parsed.path).strip("/")
    if path and "-i." in path:
        slug_part = path.split("-i.", 1)[0].replace("-", " ").strip()
        if slug_part:
            return slug_part[:180]
    if item_id is not None:
        return f"Sản phẩm Shopee #{item_id}"
    return "Sản phẩm LiveTag"


def _format_vnd(amount: int) -> str:
    return f"{amount:,}".replace(",", ".") + "đ"


async def _get_or_create_active_session(
    db: AsyncSession,
    user_id: uuid.UUID,
) -> LiveSession:
    stmt = (
        select(LiveSession)
        .where(LiveSession.user_id == user_id)
        .order_by(LiveSession.is_active.desc(), LiveSession.created_at.desc())
        .limit(1)
    )
    session = await db.scalar(stmt)
    if session is None:
        session = LiveSession(
            user_id=user_id,
            title="Phiên Live mặc định",
            platform="shopee",
            is_active=True,
        )
        db.add(session)
        await db.flush()
        await db.refresh(session)
    return session


# ---------------------------------------------------------------------------
# Live Sessions & Cart Items CRUD
# ---------------------------------------------------------------------------


@router.get("/sessions", response_model=list[LiveSessionRead])
async def list_live_sessions(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[LiveSession]:
    """List all LiveTag sessions owned by the user with pinned items."""
    stmt = (
        select(LiveSession)
        .options(selectinload(LiveSession.items))
        .where(LiveSession.user_id == current_user.id)
        .order_by(LiveSession.is_active.desc(), LiveSession.created_at.desc())
    )
    return list(await db.scalars(stmt))


@router.post(
    "/sessions",
    response_model=LiveSessionRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_live_session(
    payload: CreateLiveSessionRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> LiveSession:
    """Create a new LiveTag session; optionally mark it as the active session."""
    if payload.is_active:
        await db.execute(
            update(LiveSession)
            .where(LiveSession.user_id == current_user.id)
            .values(is_active=False)
        )

    session = LiveSession(
        user_id=current_user.id,
        title=payload.title.strip(),
        platform=payload.platform,
        notes=payload.notes.strip() if payload.notes else None,
        is_active=payload.is_active,
    )
    db.add(session)
    await db.flush()

    stmt = (
        select(LiveSession)
        .options(selectinload(LiveSession.items))
        .where(LiveSession.id == session.id)
    )
    loaded = await db.scalar(stmt)
    assert loaded is not None
    return loaded


@router.patch("/sessions/{session_id}", response_model=LiveSessionRead)
async def update_live_session(
    session_id: uuid.UUID,
    payload: UpdateLiveSessionRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> LiveSession:
    """Update a LiveTag session title, notes, or active status."""
    stmt = (
        select(LiveSession)
        .options(selectinload(LiveSession.items))
        .where(LiveSession.id == session_id, LiveSession.user_id == current_user.id)
    )
    session = await db.scalar(stmt)
    if session is None:
        raise NotFoundError("Phiên Live không tồn tại")

    if payload.is_active is True:
        await db.execute(
            update(LiveSession)
            .where(LiveSession.user_id == current_user.id, LiveSession.id != session.id)
            .values(is_active=False)
        )
        session.is_active = True
    elif payload.is_active is False:
        session.is_active = False

    if payload.title is not None:
        session.title = payload.title.strip()
    if payload.notes is not None:
        session.notes = payload.notes.strip() or None

    await db.flush()
    await db.refresh(session)
    return session


@router.delete("/sessions/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_live_session(
    session_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Delete a LiveTag session and all its pinned items."""
    session = await db.scalar(
        select(LiveSession).where(
            LiveSession.id == session_id,
            LiveSession.user_id == current_user.id,
        )
    )
    if session is None:
        raise NotFoundError("Phiên Live không tồn tại")
    await db.delete(session)


@router.get("/items", response_model=list[LiveCartItemRead])
async def list_live_items(
    session_id: uuid.UUID | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[LiveCartItem]:
    """List pinned items for the specified session or the active Live session."""
    target_session_id = session_id
    if target_session_id is None:
        active = await _get_or_create_active_session(db, current_user.id)
        target_session_id = active.id
    else:
        owned = await db.scalar(
            select(LiveSession.id).where(
                LiveSession.id == target_session_id,
                LiveSession.user_id == current_user.id,
            )
        )
        if owned is None:
            raise NotFoundError("Phiên Live không tồn tại")

    stmt = (
        select(LiveCartItem)
        .where(
            LiveCartItem.session_id == target_session_id,
            LiveCartItem.user_id == current_user.id,
        )
        .order_by(LiveCartItem.sort_order.asc(), LiveCartItem.created_at.asc())
    )
    return list(await db.scalars(stmt))


@router.post(
    "/items",
    response_model=list[LiveCartItemRead],
    status_code=status.HTTP_201_CREATED,
)
async def add_live_items(
    payload: CreateLiveItemsRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[LiveCartItem]:
    """Add single or multiple Shopee links/items into a LiveTag session."""
    combined_inputs: list[LiveItemInput] = list(payload.items)
    for raw_url in payload.urls:
        combined_inputs.append(LiveItemInput(product_url=raw_url))

    if not combined_inputs:
        raise AppError(
            "Vui lòng nhập ít nhất 1 đường dẫn sản phẩm",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    if payload.session_id is not None:
        session = await db.scalar(
            select(LiveSession).where(
                LiveSession.id == payload.session_id,
                LiveSession.user_id == current_user.id,
            )
        )
        if session is None:
            raise NotFoundError("Phiên Live không tồn tại")
    else:
        session = await _get_or_create_active_session(db, current_user.id)

    max_order = await db.scalar(
        select(LiveCartItem.sort_order)
        .where(LiveCartItem.session_id == session.id)
        .order_by(LiveCartItem.sort_order.desc())
        .limit(1)
    )
    next_order = (max_order if max_order is not None else -1) + 1

    created_items: list[LiveCartItem] = []
    for idx, entry in enumerate(combined_inputs):
        raw_product_url = str(entry.product_url)
        clean_product_url, _ = strip_tracking_params(raw_product_url)
        affiliate_url = str(entry.affiliate_url) if entry.affiliate_url else clean_product_url
        ids = extract_shopee_ids(clean_product_url)
        shop_id_str = str(ids[0]) if ids else None
        item_id_str = str(ids[1]) if ids else None

        name = (
            entry.product_name.strip()
            if entry.product_name and entry.product_name.strip()
            else _derive_product_name(clean_product_url, ids[1] if ids else None)
        )

        cart_item = LiveCartItem(
            session_id=session.id,
            user_id=current_user.id,
            product_name=name[:255],
            product_url=clean_product_url,
            affiliate_url=affiliate_url,
            shop_id=shop_id_str,
            item_id=item_id_str,
            sale_price_note=entry.sale_price_note or payload.default_sale_price_note,
            gift_note=entry.gift_note or payload.default_gift_note,
            sort_order=next_order + idx,
        )
        db.add(cart_item)
        created_items.append(cart_item)

    await db.flush()
    for item in created_items:
        await db.refresh(item)
    return created_items


@router.put("/items/reorder", response_model=list[LiveCartItemRead])
async def reorder_live_items(
    payload: ReorderLiveItemsRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[LiveCartItem]:
    """Persist new pin ordering for items inside a Live session."""
    session = await db.scalar(
        select(LiveSession).where(
            LiveSession.id == payload.session_id,
            LiveSession.user_id == current_user.id,
        )
    )
    if session is None:
        raise NotFoundError("Phiên Live không tồn tại")

    items = list(
        await db.scalars(
            select(LiveCartItem).where(
                LiveCartItem.session_id == session.id,
                LiveCartItem.user_id == current_user.id,
            )
        )
    )
    item_map = {item.id: item for item in items}

    order_index = 0
    for item_id in payload.ordered_item_ids:
        item = item_map.pop(item_id, None)
        if item is not None:
            item.sort_order = order_index
            order_index += 1

    # Preserve any remaining items at the end in previous order
    for leftover in sorted(item_map.values(), key=lambda x: x.sort_order):
        leftover.sort_order = order_index
        order_index += 1

    await db.flush()
    return sorted(items, key=lambda x: x.sort_order)


@router.patch("/items/{item_id}", response_model=LiveCartItemRead)
async def update_live_item(
    item_id: uuid.UUID,
    payload: UpdateLiveItemRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> LiveCartItem:
    """Update notes, affiliate URL, or sort order of a pinned Live item."""
    item = await db.scalar(
        select(LiveCartItem).where(
            LiveCartItem.id == item_id,
            LiveCartItem.user_id == current_user.id,
        )
    )
    if item is None:
        raise NotFoundError("Sản phẩm trong giỏ Live không tồn tại")

    if payload.product_name is not None:
        item.product_name = payload.product_name.strip()
    if payload.affiliate_url is not None:
        item.affiliate_url = str(payload.affiliate_url)
    if payload.sale_price_note is not None:
        item.sale_price_note = payload.sale_price_note.strip() or None
    if payload.gift_note is not None:
        item.gift_note = payload.gift_note.strip() or None
    if payload.sort_order is not None:
        item.sort_order = payload.sort_order

    await db.flush()
    await db.refresh(item)
    return item


@router.delete("/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_live_item(
    item_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Delete a product from a LiveTag session."""
    item = await db.scalar(
        select(LiveCartItem).where(
            LiveCartItem.id == item_id,
            LiveCartItem.user_id == current_user.id,
        )
    )
    if item is None:
        raise NotFoundError("Sản phẩm trong giỏ Live không tồn tại")
    await db.delete(item)


# ---------------------------------------------------------------------------
# VIP Tool 2: 30s Live Closing Script & Pin Comment Generator
# ---------------------------------------------------------------------------


@router.post("/script", response_model=LiveScriptResponse)
async def generate_live_script(
    payload: LiveScriptRequest,
    _current_user: User = Depends(require_vip),
) -> LiveScriptResponse:
    """Generate a 30-second Shopee Live closing script and pin comments (VIP only)."""
    name = payload.product_name.strip()
    orig = payload.original_price_vnd
    sale = min(payload.sale_price_vnd, orig)
    savings = max(0, orig - sale)
    discount_pct = round((savings / orig) * 100) if orig > 0 else 0
    orig_txt = _format_vnd(orig)
    sale_txt = _format_vnd(sale)
    savings_txt = _format_vnd(savings)

    hook = (
        f"Dừng lại 3 giây! Ai đang săn {name} thì nhìn thẳng vào giỏ hàng ngay lúc này — "
        f"deal hời nhất phiên Live hôm nay vừa lên sóng!"
    )
    pitch = (
        f"Bình thường mã {name} ngoài shop bán {orig_txt}, nhưng riêng trong phiên Live này "
        f"shop tung đúng {payload.voucher_count} voucher trợ giá chỉ còn {sale_txt}"
        + (f" (tiết kiệm ngay {savings_txt} — giảm {discount_pct}%)." if savings > 0 else ".")
    )
    close = (
        f"Số lượng chỉ còn {payload.voucher_count} suất trên giỏ Live! Bấm ngay vào giỏ hàng "
        f"góc trái màn hình, áp mã Live trước khi hết lượt — chốt đơn ngay kẻo lỡ nhé cả nhà!"
    )

    segments = [
        ScriptSegment(timeframe="0s – 5s", stage="Mở đầu giữ chân (Hook)", lines=hook),
        ScriptSegment(timeframe="5s – 18s", stage="Neo giá & Giá trị", lines=pitch),
        ScriptSegment(timeframe="18s – 30s", stage="Khan hiếm & Chốt đơn (CTA)", lines=close),
    ]

    full_script = f"[0-5s] {hook}\n\n[5-18s] {pitch}\n\n[18-30s] {close}"
    pinned_comments = [
        (
            f"🔥 DEAL SỐC {name}: {orig_txt} ➝ CHỈ CÒN {sale_txt} "
            f"(Giảm {discount_pct}%). Còn {payload.voucher_count} voucher — BẤM GIỎ HÀNG NGAY!"
        ),
        (
            f"📌 GHIM NHANH: Áp voucher Live giảm ngay {savings_txt} cho {name}. "
            f"Chỉ {payload.voucher_count} suất đầu tiên trong phiên Live!"
        ),
        (
            f"⚡ CHỚP DEAL {sale_txt} | {name} đang mở Flash Sale giỏ Live — "
            f"Bấm Mua Ngay ở góc trái để giữ suất nhé!"
        ),
    ]

    return LiveScriptResponse(
        product_name=name,
        discount_percent=discount_pct,
        savings_vnd=savings,
        segments=segments,
        full_script=full_script,
        pinned_comments=pinned_comments,
    )
