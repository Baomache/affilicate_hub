import html
import logging
import re
from typing import Literal
from urllib.parse import quote, urlparse

import httpx
from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field, HttpUrl
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.exceptions import AppError
from app.models.tool_usage_log import ToolUsageLog
from app.models.user import User
from app.routers.auth import get_current_user
from app.routers.tools import _ensure_public_url

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/video", tags=["Video Tools"])

VIDEO_EXTRACT_POINTS_COST = 10

OG_TITLE_RE = re.compile(
    r'<meta[^>]+property=["\']og:title["\'][^>]+content=["\']([^"\']+)["\']',
    re.IGNORECASE,
)
OG_IMAGE_RE = re.compile(
    r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\']+)["\']',
    re.IGNORECASE,
)
MP4_URL_RE = re.compile(r'https://[^\s"\'<>\\]+\.mp4[^\s"\'<>\\]*', re.IGNORECASE)


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------


class VideoExtractRequest(BaseModel):
    url: HttpUrl


class VideoExtractResponse(BaseModel):
    platform: Literal["tiktok", "shopee_video", "other"]
    title: str
    thumbnail_url: str | None = None
    download_url: str
    original_url: str
    resolved_url: str
    points_spent: int
    remaining_points: int
    is_fallback: bool = False
    notice: str | None = None


class VideoCaptionRequest(BaseModel):
    product_name: str = Field(min_length=2, max_length=200)
    product_url: str | None = Field(default=None, max_length=500)
    highlights: str = Field(min_length=2, max_length=600)
    tone: Literal["review", "deal", "story"] = "review"


class VideoCaptionResponse(BaseModel):
    product_name: str
    titles: list[str]
    caption: str
    hashtags: list[str]


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def detect_video_platform(url: str) -> Literal["tiktok", "shopee_video", "other"]:
    host = (urlparse(url).hostname or "").lower()
    if "tiktok.com" in host:
        return "tiktok"
    if "shopee" in host or "shp.ee" in host:
        return "shopee_video"
    return "other"


def _slugify_hashtag(text: str) -> str:
    ascii_map = str.maketrans(
        "áàảãạăắằẳẵặâấầẩẫậđéèẻẽẹêếềểễệíìỉĩịóòỏõọôốồổỗộơớờởỡợúùủũụưứừửữựýỳỷỹỵ",
        "aaaaaaaaaaaaaaaaadeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyy",
    )
    normalized = text.lower().translate(ascii_map)
    tokens = [re.sub(r"[^a-z0-9]", "", tok) for tok in normalized.split()]
    words = [tok for tok in tokens if len(tok) >= 2]
    if not words:
        return "#SanDealShopee"
    return "#" + "".join(word.capitalize() for word in words[:3])


async def _parse_tiktok_no_watermark(
    client: httpx.AsyncClient,
    target_url: str,
) -> tuple[str, str | None, str] | None:
    try:
        resp = await client.get(
            f"https://www.tikwm.com/api/?url={quote(target_url, safe='')}",
            timeout=8.0,
        )
        if resp.status_code != 200:
            return None
        payload = resp.json()
        if payload.get("code") != 0 or not isinstance(payload.get("data"), dict):
            return None
        data = payload["data"]
        play_url = data.get("play") or data.get("hdplay")
        if not play_url:
            return None
        title = str(data.get("title") or "Video TikTok không logo").strip()
        cover = data.get("cover") or data.get("origin_cover")
        return title, str(cover) if cover else None, str(play_url)
    except Exception as exc:
        logger.warning("TikTok parser fallback triggered: %s", exc)
        return None


async def _parse_shopee_video_meta(
    client: httpx.AsyncClient,
    target_url: str,
) -> tuple[str, str | None, str | None, str]:
    resolved_url = target_url
    try:
        resp = await client.get(target_url, timeout=8.0)
        resolved_url = str(resp.url)
        body = resp.text[:250_000]
        title_match = OG_TITLE_RE.search(body)
        image_match = OG_IMAGE_RE.search(body)
        mp4_match = MP4_URL_RE.search(body)

        title = (
            html.unescape(title_match.group(1)).strip()
            if title_match
            else "Shopee Video Affiliate"
        )
        thumb = html.unescape(image_match.group(1)).strip() if image_match else None
        mp4_url = (
            mp4_match.group(0).replace("\\u002F", "/").replace("\\/", "/")
            if mp4_match
            else None
        )
        return title, thumb, mp4_url, resolved_url
    except Exception as exc:
        logger.warning("Shopee Video parser fallback triggered: %s", exc)
        return "Shopee Video Affiliate", None, None, resolved_url


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------


@router.post("/extract", response_model=VideoExtractResponse)
async def extract_video_no_watermark(
    payload: VideoExtractRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> VideoExtractResponse:
    """Extract no-watermark MP4 metadata from TikTok or Shopee Video (10 points)."""
    raw_url = str(payload.url)
    _ensure_public_url(raw_url)

    user = await db.scalar(
        select(User).where(User.id == current_user.id).with_for_update()
    )
    if user is None:
        raise AppError("Tài khoản không tồn tại", status_code=status.HTTP_404_NOT_FOUND)

    cost = 0 if user.is_vip else VIDEO_EXTRACT_POINTS_COST
    if user.points_balance < cost:
        raise AppError(
            f"Số dư không đủ (cần {cost} điểm). Vui lòng nạp thêm điểm hoặc nâng cấp VIP.",
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INSUFFICIENT_POINTS",
        )

    platform = detect_video_platform(raw_url)
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
        )
    }

    title = "Video Shopee / TikTok"
    thumbnail_url: str | None = None
    download_url = raw_url
    resolved_url = raw_url
    is_fallback = False
    notice: str | None = None

    async with httpx.AsyncClient(follow_redirects=True, headers=headers) as client:
        if platform == "tiktok":
            parsed = await _parse_tiktok_no_watermark(client, raw_url)
            if parsed:
                title, thumbnail_url, download_url = parsed
            else:
                is_fallback = True
                title = "TikTok Video (Parser Fallback)"
                download_url = raw_url
                notice = (
                    "Nguồn TikTok đang giới hạn tốc độ truy vấn; hệ thống đã trả về link gốc "
                    "để bạn tải hoặc thử lại sau ít phút."
                )
        else:
            parsed_title, parsed_thumb, parsed_mp4, resolved_url = await _parse_shopee_video_meta(
                client, raw_url
            )
            title = parsed_title
            thumbnail_url = parsed_thumb
            if parsed_mp4:
                download_url = parsed_mp4
            else:
                is_fallback = True
                download_url = resolved_url
                notice = (
                    "Shopee Video bảo vệ luồng MP4 trực tiếp qua Anti-bot; đã giải mã URL đích "
                    "sạch và thông tin xem trước an toàn."
                )

    user.points_balance -= cost
    db.add(
        ToolUsageLog(
            user_id=user.id,
            tool_code="VIDEO_EXTRACT",
            points_spent=cost,
        )
    )
    await db.flush()

    return VideoExtractResponse(
        platform=platform,
        title=title,
        thumbnail_url=thumbnail_url,
        download_url=download_url,
        original_url=raw_url,
        resolved_url=resolved_url,
        points_spent=cost,
        remaining_points=user.points_balance,
        is_fallback=is_fallback,
        notice=notice,
    )


@router.post("/caption", response_model=VideoCaptionResponse)
async def generate_video_caption(
    payload: VideoCaptionRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> VideoCaptionResponse:
    """Generate 3 viral Shopee Video titles, caption copy, and recommended hashtags."""
    name = payload.product_name.strip()
    highlights = [
        line.strip(" -•")
        for line in re.split(r"[,;\n]+", payload.highlights)
        if line.strip(" -•")
    ]
    bullet_text = (
        "\n".join(f"✅ {item}" for item in highlights[:5])
        or f"✅ {payload.highlights.strip()}"
    )

    if payload.tone == "deal":
        titles = [
            f"Sốc thật sự! {name} đang trợ giá sâu mà vẫn xịn thế này ư? 😱",
            f"Khoan mua {name} nếu chưa áp voucher góc trái video này!",
            f"Deal hời hôm nay: {name} — mua 1 lần dùng mê luôn 🔥",
        ]
        cta = "👇 Bấm ngay giỏ hàng màu cam góc trái để săn giá ưu đãi trước khi hết voucher nha!"
    elif payload.tone == "story":
        titles = [
            f"Hối hận vì không biết tới {name} sớm hơn... 😭",
            f"Thử {name} 7 ngày và cái kết bất ngờ cho dân hay săn sale!",
            f"Chuyện thật: từ ngày có {name}, cuộc sống nhàn hơn hẳn ✨",
        ]
        cta = "🛒 Link sản phẩm chính hãng mình ghim sẵn ở giỏ hàng góc trái màn hình nhé!"
    else:
        titles = [
            f"Review chân thật {name}: Có đáng tiền như lời đồn? 👀",
            f"3 điểm ăn tiền nhất của {name} khiến ai cũng chốt đơn!",
            f"Unbox nhanh {name} — nhìn thực tế là hiểu sao bán chạy 🔥",
        ]
        cta = "🧡 Nhấn giỏ hàng góc trái bên dưới để xem thêm đánh giá và đặt mua giá tốt nhé!"

    link_line = f"\n🔗 Link tham khảo: {payload.product_url.strip()}" if payload.product_url else ""
    caption = (
        f"{titles[0]}\n\n"
        f"Điểm nổi bật của {name}:\n"
        f"{bullet_text}\n\n"
        f"{cta}"
        f"{link_line}"
    )

    product_tag = _slugify_hashtag(name)
    hashtags = list(
        dict.fromkeys(
            [
                "#ShopeeVideo",
                "#ShopeeHaul",
                "#ReviewCoTam",
                "#SanSaleShopee",
                "#DealHoiMoiNgay",
                "#GocReview",
                product_tag,
            ]
        )
    )

    db.add(
        ToolUsageLog(
            user_id=current_user.id,
            tool_code="VIDEO_CAPTION",
            points_spent=0,
        )
    )
    await db.flush()

    return VideoCaptionResponse(
        product_name=name,
        titles=titles,
        caption=caption,
        hashtags=hashtags,
    )
