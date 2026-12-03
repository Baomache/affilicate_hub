import ipaddress
import logging
import re
import secrets
import socket
import string
import uuid
from datetime import datetime
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, Request, status
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, ConfigDict, Field, HttpUrl, field_validator
from redis.asyncio import Redis
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import AsyncSessionLocal, get_db
from app.core.exceptions import AppError, ConflictError, NotFoundError
from app.core.redis import get_redis
from app.models.short_link import ShortLink
from app.models.user import User
from app.modules.shopee.client import ShopeeAffiliateClient
from app.routers.auth import get_current_user, require_vip

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/tools", tags=["Tools"])
redirect_router = APIRouter(tags=["ShortLink Redirect"])

SHORTLINK_CACHE_TTL_SECONDS = 86_400  # 24 hours
SLUG_ALPHABET = string.ascii_letters + string.digits
SLUG_REGEX = re.compile(r"^[a-zA-Z0-9_-]{3,64}$")
RESERVED_SLUGS = frozenset({"api", "docs", "redoc", "health", "login", "admin", "s"})

TRACKING_QUERY_PREFIXES = (
    "utm_",
    "af_",
    "aff_",
    "laz_",
    "tt_",
    "fb_",
    "ga_",
)
TRACKING_QUERY_KEYS = frozenset(
    {
        "uls_trackid",
        "sp_atk",
        "xptdk",
        "fbclid",
        "gclid",
        "ttclid",
        "msclkid",
        "dsource",
        "mmp_pid",
        "share_channel_code",
        "is_from_login",
        "is_from_webapp",
        "sender_device",
        "web_id",
        "checksum",
        "_r",
        "_t",
        "ug_source",
        "click_id",
        "clicktrackinfo",
        "pvid",
        "scm",
        "spm",
        "sub_id",
        "exlaz",
        "mkttid",
        "traffic_source",
        "smtt",
        "refer_source",
        "u_code",
        "sec_uid",
    }
)

SHOPEE_PRODUCT_PATTERNS = (
    re.compile(r"-i\.(\d+)\.(\d+)"),
    re.compile(r"/product/(\d+)/(\d+)"),
)


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------


class CleanLinkRequest(BaseModel):
    url: HttpUrl


class CleanLinkResponse(BaseModel):
    original_url: str
    resolved_url: str
    clean_url: str
    removed_params: list[str]


class CreateShortLinkRequest(BaseModel):
    original_url: HttpUrl
    affiliate_url: HttpUrl | None = None
    sub_id: str | None = Field(default=None, max_length=128)
    custom_slug: str | None = Field(default=None, max_length=64)

    @field_validator("custom_slug")
    @classmethod
    def validate_custom_slug(cls, value: str | None) -> str | None:
        if value is None:
            return None
        trimmed = value.strip()
        if not trimmed:
            return None
        if not SLUG_REGEX.match(trimmed) or trimmed.lower() in RESERVED_SLUGS:
            raise ValueError(
                "Slug phải dài 3-64 ký tự (chữ, số, '-' hoặc '_') và không dùng từ khóa hệ thống"
            )
        return trimmed


class ShortLinkItemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    slug: str
    short_url: str
    original_url: str
    affiliate_url: str
    sub_id: str | None = None
    clicks_count: int
    created_at: datetime


class CommissionLookupRequest(BaseModel):
    url: HttpUrl


class CommissionLookupResponse(BaseModel):
    shop_id: int
    item_id: int
    product_name: str
    price_vnd: float
    commission_rate_percent: float
    estimated_commission_vnd: float
    shop_name: str | None = None
    image_url: str | None = None
    product_link: str | None = None
    offer_link: str | None = None


# ---------------------------------------------------------------------------
# Internal Helpers
# ---------------------------------------------------------------------------


def _ensure_public_url(raw_url: str) -> None:
    """Reject loopback/private hosts to prevent SSRF during redirect following."""
    parsed = urlparse(raw_url)
    hostname = parsed.hostname
    if not hostname:
        raise AppError("URL không hợp lệ", status_code=status.HTTP_400_BAD_REQUEST)

    lowered = hostname.lower()
    if lowered in ("localhost", "127.0.0.1", "::1") or lowered.endswith(".local"):
        raise AppError("Không hỗ trợ URL nội bộ", status_code=status.HTTP_400_BAD_REQUEST)

    try:
        ip = ipaddress.ip_address(lowered)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
            raise AppError(
                "Không hỗ trợ địa chỉ IP nội bộ",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
    except ValueError:
        # Domain name: verify resolved IP if reachable (skip cleanly if DNS disabled in unit tests)
        try:
            resolved_ip = ipaddress.ip_address(socket.gethostbyname(lowered))
            if (
                resolved_ip.is_private
                or resolved_ip.is_loopback
                or resolved_ip.is_link_local
                or resolved_ip.is_reserved
            ):
                raise AppError(
                    "Không hỗ trợ tên miền trỏ tới IP nội bộ",
                    status_code=status.HTTP_400_BAD_REQUEST,
                )
        except OSError:
            pass


def _is_tracking_param(param_name: str) -> bool:
    lowered = param_name.lower()
    if lowered in TRACKING_QUERY_KEYS:
        return True
    return any(lowered.startswith(prefix) for prefix in TRACKING_QUERY_PREFIXES)


def strip_tracking_params(raw_url: str) -> tuple[str, list[str]]:
    """Remove affiliate/analytics tracking query parameters while keeping clean path."""
    parsed = urlparse(raw_url)
    kept_params: list[tuple[str, str]] = []
    removed_params: list[str] = []

    for key, val in parse_qsl(parsed.query, keep_blank_values=False):
        if _is_tracking_param(key):
            removed_params.append(key)
        else:
            kept_params.append((key, val))

    clean_query = urlencode(kept_params)
    clean_url = urlunparse(
        (parsed.scheme, parsed.netloc, parsed.path, parsed.params, clean_query, "")
    )
    return clean_url, removed_params


async def resolve_redirect_url(raw_url: str) -> str:
    """Follow HTTP redirects using httpx.AsyncClient to uncover destination URL."""
    _ensure_public_url(raw_url)
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
        ),
        "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.8",
    }
    try:
        async with httpx.AsyncClient(
            follow_redirects=True,
            timeout=10.0,
            headers=headers,
        ) as client:
            response = await client.get(raw_url)
            final_url = str(response.url)
    except httpx.HTTPError as exc:
        raise AppError(
            f"Không thể truy cập hoặc giải mã liên kết: {exc}",
            status_code=status.HTTP_502_BAD_GATEWAY,
            code="LINK_RESOLVE_FAILED",
        ) from exc

    _ensure_public_url(final_url)
    return final_url


def extract_shopee_ids(url: str) -> tuple[int, int] | None:
    """Extract (shop_id, item_id) from Shopee product URLs."""
    for pattern in SHOPEE_PRODUCT_PATTERNS:
        match = pattern.search(url)
        if match:
            return int(match.group(1)), int(match.group(2))
    return None


async def _generate_unique_slug(db: AsyncSession) -> str:
    for _ in range(10):
        candidate = "".join(secrets.choice(SLUG_ALPHABET) for _ in range(6))
        exists = await db.scalar(select(ShortLink.id).where(ShortLink.slug == candidate))
        if not exists:
            return candidate
    raise AppError(
        "Không thể sinh slug ngẫu nhiên, vui lòng thử lại",
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        code="SLUG_GENERATION_FAILED",
    )


async def _increment_short_link_clicks(slug: str) -> None:
    """Atomically increment clicks_count in Postgres using a fresh background session."""
    try:
        async with AsyncSessionLocal() as bg_db:
            await bg_db.execute(
                update(ShortLink)
                .where(ShortLink.slug == slug)
                .values(clicks_count=ShortLink.clicks_count + 1)
            )
            await bg_db.commit()
    except Exception as exc:
        logger.error("Failed to increment click count for slug %s: %s", slug, exc)


def _format_short_link(link: ShortLink, request: Request) -> ShortLinkItemResponse:
    base_url = str(request.base_url).rstrip("/")
    return ShortLinkItemResponse(
        id=link.id,
        slug=link.slug,
        short_url=f"{base_url}/s/{link.slug}",
        original_url=link.original_url,
        affiliate_url=link.affiliate_url,
        sub_id=link.sub_id,
        clicks_count=link.clicks_count,
        created_at=link.created_at,
    )


def _to_float(value: object, default: float = 0.0) -> float:
    if value is None:
        return default
    try:
        return float(str(value).replace(",", "").strip())
    except ValueError:
        return default


# ---------------------------------------------------------------------------
# Tool Endpoints
# ---------------------------------------------------------------------------


@router.post("/clean-link", response_model=CleanLinkResponse)
async def clean_link(
    payload: CleanLinkRequest,
    _current_user: User = Depends(get_current_user),
) -> CleanLinkResponse:
    """Follow redirects and strip tracking query parameters from Shopee/TikTok/Lazada URLs."""
    raw_url = str(payload.url)
    resolved_url = await resolve_redirect_url(raw_url)
    clean_url, removed_params = strip_tracking_params(resolved_url)

    return CleanLinkResponse(
        original_url=raw_url,
        resolved_url=resolved_url,
        clean_url=clean_url,
        removed_params=removed_params,
    )


@router.post(
    "/short-link",
    response_model=ShortLinkItemResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_short_link(
    payload: CreateShortLinkRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    redis: Redis = Depends(get_redis),
) -> ShortLinkItemResponse:
    """Create a tracked ShortLink and cache slug -> affiliate_url in Redis (TTL 24h)."""
    if payload.custom_slug:
        existing = await db.scalar(
            select(ShortLink.id).where(ShortLink.slug == payload.custom_slug)
        )
        if existing:
            raise ConflictError("Custom slug đã tồn tại, vui lòng chọn slug khác")
        slug = payload.custom_slug
    else:
        slug = await _generate_unique_slug(db)

    original = str(payload.original_url)
    affiliate = str(payload.affiliate_url or payload.original_url)
    sub_id = payload.sub_id.strip() if payload.sub_id else None

    link = ShortLink(
        user_id=current_user.id,
        slug=slug,
        original_url=original,
        affiliate_url=affiliate,
        sub_id=sub_id,
    )
    db.add(link)
    await db.flush()
    await db.refresh(link)

    try:
        await redis.set(
            f"shortlink:{link.slug}",
            link.affiliate_url,
            ex=SHORTLINK_CACHE_TTL_SECONDS,
        )
    except Exception as exc:
        logger.warning("Redis cache write skipped for slug %s: %s", link.slug, exc)

    return _format_short_link(link, request)


@router.get("/short-links", response_model=list[ShortLinkItemResponse])
async def list_my_short_links(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ShortLinkItemResponse]:
    """List ShortLinks created by the authenticated user ordered newest first."""
    stmt = (
        select(ShortLink)
        .where(ShortLink.user_id == current_user.id)
        .order_by(ShortLink.created_at.desc())
        .limit(100)
    )
    links = list(await db.scalars(stmt))
    return [_format_short_link(link, request) for link in links]


@router.post("/commission", response_model=CommissionLookupResponse)
async def lookup_shopee_commission(
    payload: CommissionLookupRequest,
    _current_user: User = Depends(require_vip),
) -> CommissionLookupResponse:
    """Extract Shopee shop_id/item_id and query Shopee Affiliate Open API for commission."""
    raw_url = str(payload.url)
    ids = extract_shopee_ids(raw_url)
    if ids is None:
        resolved_url = await resolve_redirect_url(raw_url)
        ids = extract_shopee_ids(resolved_url)

    if ids is None:
        raise AppError(
            "Không tìm thấy shop_id và item_id hợp lệ trong liên kết Shopee",
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_SHOPEE_PRODUCT_URL",
        )

    shop_id, item_id = ids
    if settings.MOCK_SHOPEE_API:
        mock_price = 249_000.0
        mock_rate_percent = 9.5
        return CommissionLookupResponse(
            shop_id=shop_id,
            item_id=item_id,
            product_name=f"[MOCK] Sản phẩm Shopee #{item_id}",
            price_vnd=mock_price,
            commission_rate_percent=mock_rate_percent,
            estimated_commission_vnd=round(mock_price * (mock_rate_percent / 100), 2),
            shop_name=f"Shopee Official #{shop_id}",
            image_url=None,
            product_link=f"https://shopee.vn/product/{shop_id}/{item_id}",
            offer_link=f"https://s.shopee.vn/mock-{item_id}",
        )

    if (
        not settings.SHOPEE_AFFILIATE_APP_ID
        or not settings.SHOPEE_AFFILIATE_SECRET
        or settings.SHOPEE_AFFILIATE_APP_ID == "your-shopee-affiliate-app-id"
    ):
        raise AppError(
            "Chưa cấu hình SHOPEE_AFFILIATE_APP_ID và SHOPEE_AFFILIATE_SECRET",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code="SHOPEE_API_UNCONFIGURED",
        )

    query = """
    query ProductOfferLookup($itemId: Int64, $shopId: Int64) {
      productOfferV2(itemId: $itemId, shopId: $shopId, limit: 1) {
        nodes {
          itemId
          shopId
          productName
          price
          priceMin
          commissionRate
          commission
          shopName
          imageUrl
          productLink
          offerLink
        }
      }
    }
    """
    client = ShopeeAffiliateClient()
    try:
        result = await client.execute_graphql(
            query,
            {"itemId": item_id, "shopId": shop_id},
        )
    except httpx.HTTPError as exc:
        raise AppError(
            f"Lỗi kết nối Shopee Affiliate API: {exc}",
            status_code=status.HTTP_502_BAD_GATEWAY,
            code="SHOPEE_API_ERROR",
        ) from exc

    errors = result.get("errors")
    if errors:
        raise AppError(
            f"Shopee API error: {errors[0].get('message', 'Unknown error')}",
            status_code=status.HTTP_502_BAD_GATEWAY,
            code="SHOPEE_GRAPHQL_ERROR",
        )

    nodes = result.get("data", {}).get("productOfferV2", {}).get("nodes") or []
    if not nodes:
        raise NotFoundError("Không tìm thấy thông tin hoa hồng cho sản phẩm này trên Shopee")

    product = nodes[0]
    price_vnd = _to_float(product.get("price") or product.get("priceMin"))
    raw_rate = _to_float(product.get("commissionRate"))
    commission_rate_percent = round(raw_rate * 100, 2) if raw_rate <= 1 else round(raw_rate, 2)

    raw_commission = _to_float(product.get("commission"), default=-1.0)
    estimated_commission = (
        round(raw_commission, 2)
        if raw_commission >= 0
        else round(price_vnd * (commission_rate_percent / 100), 2)
    )

    return CommissionLookupResponse(
        shop_id=shop_id,
        item_id=item_id,
        product_name=str(product.get("productName") or f"Sản phẩm #{item_id}"),
        price_vnd=price_vnd,
        commission_rate_percent=commission_rate_percent,
        estimated_commission_vnd=estimated_commission,
        shop_name=product.get("shopName"),
        image_url=product.get("imageUrl"),
        product_link=product.get("productLink"),
        offer_link=product.get("offerLink"),
    )


# ---------------------------------------------------------------------------
# Root Short-Link Redirect Endpoint
# ---------------------------------------------------------------------------


@redirect_router.get("/s/{slug}")
async def redirect_short_link(
    slug: str,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    redis: Redis = Depends(get_redis),
) -> RedirectResponse:
    """Resolve short link slug from Redis first (Postgres fallback) and redirect 302."""
    cache_key = f"shortlink:{slug}"
    target_url: str | None = None

    try:
        target_url = await redis.get(cache_key)
    except Exception as exc:
        logger.warning("Redis read failed for slug %s: %s", slug, exc)

    if target_url is None:
        link = await db.scalar(select(ShortLink).where(ShortLink.slug == slug))
        if link is None:
            raise NotFoundError("Short link không tồn tại hoặc đã hết hạn")

        target_url = link.affiliate_url
        try:
            await redis.set(cache_key, target_url, ex=SHORTLINK_CACHE_TTL_SECONDS)
        except Exception as exc:
            logger.warning("Redis warm failed for slug %s: %s", slug, exc)

    background_tasks.add_task(_increment_short_link_clicks, slug)
    return RedirectResponse(url=target_url, status_code=status.HTTP_302_FOUND)
