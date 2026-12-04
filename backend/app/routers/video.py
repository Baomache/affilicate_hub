import asyncio
import html
import json
import logging
import re
import time
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Any, Literal
from urllib.parse import parse_qs, quote, unquote, urljoin, urlparse

import httpx
import jwt
from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import StreamingResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field, HttpUrl
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.exceptions import AppError, UnauthorizedError
from app.core.security import decode_token
from app.models.tool_usage_log import ToolUsageLog
from app.models.user import User
from app.routers.auth import get_current_user
from app.routers.tools import _ensure_public_url

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/video", tags=["Video Tools"])
optional_bearer = HTTPBearer(auto_error=False)

VIDEO_EXTRACT_POINTS_COST = 10
PROXY_TOKEN_TTL_SECONDS = 3600
BROWSER_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

OG_TITLE_RE = re.compile(
    r'<meta[^>]+property=["\']og:title["\'][^>]+content=["\']([^"\']+)["\']',
    re.IGNORECASE,
)
OG_IMAGE_RE = re.compile(
    r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\']+)["\']',
    re.IGNORECASE,
)
META_VIDEO_TAG_RE = re.compile(
    r'<meta[^>]+(?:property|name)=["\'](?:og:video(?::[^"\']*)?|twitter:player(?::[^"\']*)?)["\'][^>]*>',
    re.IGNORECASE,
)
META_REFRESH_URL_RE = re.compile(
    r'<meta[^>]+http-equiv=["\']refresh["\'][^>]+content=["\'][^"\']*url=([^"\'>;\s]+)',
    re.IGNORECASE,
)
JS_REDIRECT_URL_RE = re.compile(
    r'(?:window\.location(?:\.href)?|location\.replace)\s*(?:=|\()\s*["\'](https?://[^"\']+)["\']',
    re.IGNORECASE,
)
SHOPEE_PATH_ID_RE = re.compile(r"/(?:video|share-video|feed|post)/([A-Za-z0-9_-]{6,})")
SHOPEE_JSON_ID_RE = re.compile(
    r'"(video_?id|post_?id|feed_?id|media_?id)"\s*:\s*"?([A-Za-z0-9_-]{6,})"?',
    re.IGNORECASE,
)
SCRIPT_JSON_RE = re.compile(
    r'<script[^>]*>(.*?)</script>',
    re.IGNORECASE | re.DOTALL,
)
TIKTOK_REHYDRATION_RE = re.compile(
    r'<script[^>]+id=["\']__UNIVERSAL_DATA_FOR_REHYDRATION__["\'][^>]*>(.*?)</script>',
    re.IGNORECASE | re.DOTALL,
)
CLEAN_CDN_URL_RE = re.compile(
    r'https://[^\s"\'<>\\]*(?:cvf\.shopee\.vn|sv\.shopee\.vn|cf\.shopee\.vn|mms|vod\.shopee)[^\s"\'<>\\]*',
    re.IGNORECASE,
)
SCRUB_CLEAN_HINT_RE = re.compile(
    r"(?:no[-_]?wm|no[-_]?watermark|watermark[-_]?free)",
    re.IGNORECASE,
)
WATERMARK_INDICATOR_RE = re.compile(
    r"(?:wmplay|download_?addr|(?<![a-z])(?:_wm|-wm)(?=[./?&#_-]|$)|/wm/|watermarked|"
    r"(?:^|[?&])(?:wm|watermark|logo|is_wm)=1(?:&|$))",
    re.IGNORECASE,
)

SHOPEE_BLACKLIST_JSON_KEYS = frozenset(
    {
        "og:video",
        "og_video",
        "wm_video_url",
        "wm_url",
        "watermark_url",
        "watermark_video_url",
        "watermarked_url",
        "share_video_url",
        "download_url_wm",
    }
)
SHOPEE_PRIORITY_KEYS_TIER1 = (
    "origin_video_url",
    "originVideoUrl",
    "original_video_url",
    "raw_video_url",
)
SHOPEE_PRIORITY_KEYS_TIER2 = (
    "video_url",
    "videoUrl",
    "play_url",
    "playUrl",
    "playback_url",
    "playbackUrl",
    "cdn_url",
    "media_url",
)


# ---------------------------------------------------------------------------
# Internal Structures
# ---------------------------------------------------------------------------


@dataclass
class ParsedVideoMedia:
    title: str
    thumbnail_url: str | None
    video_url: str
    source: str
    resolved_url: str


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
    proxy_download_url: str | None = None
    original_url: str
    resolved_url: str
    points_spent: int
    remaining_points: int
    is_fallback: bool = False
    is_watermark_free: bool = False
    source: str | None = None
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


def _is_watermarked_video_url(url: str) -> bool:
    """Return True if the URL path/query carries watermark/logo indicators."""
    parsed = urlparse(url)
    target = f"{parsed.path}?{parsed.query}".lower()
    scrubbed = SCRUB_CLEAN_HINT_RE.sub("", target)
    return bool(WATERMARK_INDICATOR_RE.search(scrubbed))


def _normalize_external_url(raw: str, base: str | None = None) -> str | None:
    cleaned = html.unescape(raw).replace("\\u002F", "/").replace("\\/", "/").strip()
    if not cleaned:
        return None
    if cleaned.startswith("//"):
        cleaned = f"https:{cleaned}"
    elif cleaned.startswith("/") and base:
        cleaned = urljoin(base, cleaned)
    if not cleaned.startswith(("http://", "https://")):
        return None
    return cleaned


def _sanitize_download_filename(title: str | None, platform: str) -> str:
    base = re.sub(r"[^a-zA-Z0-9_-]+", "_", (title or "").strip()).strip("_")
    if len(base) < 3:
        base = f"affiliatehub_{platform}"
    base = base[:48]
    if not base.lower().endswith(".mp4"):
        base = f"{base}.mp4"
    return base


def _build_cdn_headers(
    target_url: str,
    platform: Literal["tiktok", "shopee_video", "other"],
) -> dict[str, str]:
    host = (urlparse(target_url).hostname or "").lower()
    headers = {
        "User-Agent": BROWSER_USER_AGENT,
        "Accept": "*/*",
        "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
    }
    if "tikwm.com" in host:
        headers["Referer"] = "https://www.tikwm.com/"
        headers["Origin"] = "https://www.tikwm.com"
    elif platform == "tiktok" or any(
        key in host for key in ("tiktok", "byteoversea", "ibytedtos", "muscdn")
    ):
        headers["Referer"] = "https://www.tiktok.com/"
        headers["Origin"] = "https://www.tiktok.com"
    elif platform == "shopee_video" or any(
        key in host for key in ("shopee", "shp.ee", "mms")
    ):
        headers["Referer"] = "https://sv.shopee.vn/"
        headers["Origin"] = "https://sv.shopee.vn"
    return headers


def create_download_proxy_token(
    target_url: str,
    platform: Literal["tiktok", "shopee_video", "other"],
    filename: str,
) -> str:
    payload = {
        "u": target_url,
        "p": platform,
        "f": filename,
        "exp": int(time.time()) + PROXY_TOKEN_TTL_SECONDS,
        "typ": "video_dl",
    }
    return jwt.encode(payload, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)


def _decode_download_proxy_token(token: str) -> tuple[str, Literal["tiktok", "shopee_video", "other"], str]:
    try:
        payload = jwt.decode(
            token,
            settings.JWT_SECRET_KEY,
            algorithms=[settings.JWT_ALGORITHM],
        )
    except jwt.PyJWTError as exc:
        raise UnauthorizedError("Token tải video không hợp lệ hoặc đã hết hạn") from exc

    if payload.get("typ") != "video_dl" or not payload.get("u"):
        raise UnauthorizedError("Token tải video không hợp lệ")

    raw_platform = str(payload.get("p") or "other")
    platform: Literal["tiktok", "shopee_video", "other"] = (
        raw_platform if raw_platform in ("tiktok", "shopee_video", "other") else "other"
    )
    filename = _sanitize_download_filename(str(payload.get("f") or ""), platform)
    return str(payload["u"]), platform, filename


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


# ---------------------------------------------------------------------------
# TikTok No-Watermark Parsers
# ---------------------------------------------------------------------------


def _select_clean_ytdlp_format(info: dict[str, Any]) -> str | None:
    """Pick clean non-watermarked play_addr format from yt-dlp info dict."""
    formats = info.get("formats") or []
    ranked: list[tuple[tuple[int, int, int, float], str]] = []

    for fmt in formats:
        if not isinstance(fmt, dict):
            continue
        url = _normalize_external_url(str(fmt.get("url") or ""))
        if not url or _is_watermarked_video_url(url):
            continue

        note = str(fmt.get("format_note") or "").lower()
        fmt_id = str(fmt.get("format_id") or "").lower()
        fmt_desc = str(fmt.get("format") or "").lower()
        combined_meta = f"{note} {fmt_id} {fmt_desc}"

        if any(
            bad in combined_meta
            for bad in ("watermark", "watermarked", "download_addr", "downloadaddr")
        ):
            continue
        if fmt.get("vcodec") == "none":
            continue

        is_play_addr = int("play_addr" in combined_meta or "play" in fmt_id)
        has_audio = int(fmt.get("acodec") not in (None, "none"))
        height = int(fmt.get("height") or 0)
        tbr = float(fmt.get("tbr") or 0.0)
        ranked.append(((is_play_addr, has_audio, height, tbr), url))

    if ranked:
        ranked.sort(key=lambda item: item[0], reverse=True)
        return ranked[0][1]

    top_url = _normalize_external_url(str(info.get("url") or ""))
    if top_url and not _is_watermarked_video_url(top_url):
        return top_url
    return None


async def _parse_tiktok_via_ytdlp(target_url: str) -> ParsedVideoMedia | None:
    try:
        import yt_dlp  # type: ignore[import-not-found]
    except ImportError:
        return None

    def _extract_sync() -> dict[str, Any] | None:
        ydl_opts = {
            "quiet": True,
            "no_warnings": True,
            "skip_download": True,
            "http_headers": {"User-Agent": BROWSER_USER_AGENT},
        }
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            extracted = ydl.extract_info(target_url, download=False)
            return extracted if isinstance(extracted, dict) else None

    try:
        info = await asyncio.to_thread(_extract_sync)
        if not info:
            return None
        clean_url = _select_clean_ytdlp_format(info)
        if not clean_url:
            return None
        title = str(info.get("title") or "Video TikTok không logo").strip()
        thumb = _normalize_external_url(str(info.get("thumbnail") or ""))
        resolved = _normalize_external_url(str(info.get("webpage_url") or "")) or target_url
        return ParsedVideoMedia(
            title=title,
            thumbnail_url=thumb,
            video_url=clean_url,
            source="ytdlp_play_addr_clean",
            resolved_url=resolved,
        )
    except Exception as exc:
        logger.debug("TikTok yt-dlp extractor failed: %s", exc)
        return None


def _extract_tiktok_from_web_html(body: str, resolved_url: str) -> ParsedVideoMedia | None:
    match = TIKTOK_REHYDRATION_RE.search(body)
    if not match:
        return None
    try:
        raw_json = json.loads(html.unescape(match.group(1)))
    except json.JSONDecodeError:
        return None

    scope = raw_json.get("__DEFAULT_SCOPE__") if isinstance(raw_json, dict) else None
    detail = scope.get("webapp.video-detail") if isinstance(scope, dict) else None
    item = detail.get("itemInfo", {}).get("itemStruct") if isinstance(detail, dict) else None
    if not isinstance(item, dict):
        return None

    video = item.get("video")
    if not isinstance(video, dict):
        return None

    # Strictly prefer bitrateInfo[*].PlayAddr or playAddr; NEVER read downloadAddr!
    candidates: list[str] = []
    for entry in video.get("bitrateInfo") or []:
        if isinstance(entry, dict):
            play_addr = entry.get("PlayAddr")
            if isinstance(play_addr, dict):
                for url in play_addr.get("UrlList") or []:
                    norm = _normalize_external_url(str(url))
                    if norm:
                        candidates.append(norm)
    if video.get("playAddr"):
        norm = _normalize_external_url(str(video["playAddr"]))
        if norm:
            candidates.append(norm)

    for candidate in candidates:
        if not _is_watermarked_video_url(candidate):
            title = str(item.get("desc") or "Video TikTok không logo").strip()
            cover = _normalize_external_url(str(video.get("originCover") or video.get("cover") or ""))
            return ParsedVideoMedia(
                title=title,
                thumbnail_url=cover,
                video_url=candidate,
                source="tiktok_web_play_addr",
                resolved_url=resolved_url,
            )
    return None


async def _parse_tiktok_no_watermark(
    client: httpx.AsyncClient,
    target_url: str,
) -> ParsedVideoMedia | None:
    # 1. Primary: TikWM API forcing hd=1 -> STRICTLY hdplay first, then play (NEVER wmplay!)
    try:
        resp = await client.get(
            f"https://www.tikwm.com/api/?url={quote(target_url, safe='')}&hd=1",
            headers={"Referer": "https://www.tikwm.com/"},
            timeout=10.0,
        )
        if resp.status_code == 200:
            payload = resp.json()
            data = payload.get("data") if payload.get("code") == 0 else None
            if isinstance(data, dict):
                title = str(data.get("title") or "Video TikTok không logo").strip()
                raw_cover = str(data.get("origin_cover") or data.get("cover") or "")
                cover = _normalize_external_url(raw_cover, base="https://www.tikwm.com")
                for key, src_name in (("hdplay", "tikwm_hdplay"), ("play", "tikwm_play")):
                    raw_play = data.get(key)
                    if not raw_play:
                        continue
                    clean_url = _normalize_external_url(str(raw_play), base="https://www.tikwm.com")
                    if clean_url and not _is_watermarked_video_url(clean_url):
                        return ParsedVideoMedia(
                            title=title,
                            thumbnail_url=cover,
                            video_url=clean_url,
                            source=src_name,
                            resolved_url=target_url,
                        )
    except Exception as exc:
        logger.warning("TikTok tikwm parser failed: %s", exc)

    # 2. Secondary: yt-dlp with clean play_addr format selection (if installed)
    ytdlp_result = await _parse_tiktok_via_ytdlp(target_url)
    if ytdlp_result:
        return ytdlp_result

    # 3. Tertiary: Direct TikTok HTML hydration state (playAddr, never downloadAddr)
    try:
        page_resp = await client.get(
            target_url,
            headers={"Referer": "https://www.tiktok.com/"},
            follow_redirects=True,
            timeout=10.0,
        )
        if page_resp.status_code < 400:
            return _extract_tiktok_from_web_html(page_resp.text, str(page_resp.url))
    except Exception as exc:
        logger.warning("TikTok web state parser failed: %s", exc)
    return None


# ---------------------------------------------------------------------------
# Shopee Video No-Watermark Parsers
# ---------------------------------------------------------------------------


def _extract_shopee_video_ids(resolved_url: str, html_body: str = "") -> dict[str, str]:
    ids: dict[str, str] = {}
    parsed = urlparse(resolved_url)
    qs = parse_qs(parsed.query)

    for key in ("post_id", "postId", "feed_id", "feedId"):
        if qs.get(key):
            ids["post_id"] = qs[key][0].strip()
            break
    for key in ("video_id", "videoId", "media_id", "id"):
        if qs.get(key):
            ids["video_id"] = qs[key][0].strip()
            break

    path_match = SHOPEE_PATH_ID_RE.search(parsed.path)
    if path_match and "post_id" not in ids and "video_id" not in ids:
        ids["post_id"] = path_match.group(1)

    if html_body:
        for field_name, val in SHOPEE_JSON_ID_RE.findall(html_body[:300_000]):
            lowered = field_name.lower()
            if "post" in lowered or "feed" in lowered:
                ids.setdefault("post_id", val)
            else:
                ids.setdefault("video_id", val)

    return ids


def _search_shopee_json_for_clean_video(
    obj: Any,
    in_blacklist: bool = False,
) -> tuple[str | None, str | None, str | None, str | None]:
    """
    Walk JSON payload looking for clean Shopee video URL + title + cover.
    Returns (video_url, source_tag, title, cover_url).
    Strictly ignores watermarked/og_video keys and URLs with _wm/watermark markers.
    """
    best_tier2: tuple[str, str] | None = None
    best_tier3: tuple[str, str] | None = None
    found_title: str | None = None
    found_cover: str | None = None

    def _walk(node: Any, blocked: bool) -> tuple[str, str] | None:
        nonlocal best_tier2, best_tier3, found_title, found_cover

        if isinstance(node, dict):
            if found_title is None:
                for tk in ("title", "caption", "desc", "video_title", "feed_title"):
                    val = node.get(tk)
                    if isinstance(val, str) and len(val.strip()) >= 2:
                        found_title = val.strip()
                        break

            if found_cover is None:
                for ck in ("cover_url", "origin_cover", "thumb_url", "cover", "thumbnail"):
                    val = node.get(ck)
                    norm = _normalize_external_url(str(val)) if isinstance(val, str) else None
                    if norm:
                        found_cover = norm
                        break

            # Tier 1 keys (origin_video_url) checked before recursion
            if not blocked:
                for key in SHOPEE_PRIORITY_KEYS_TIER1:
                    val = node.get(key)
                    if isinstance(val, str):
                        norm = _normalize_external_url(val)
                        if norm and not _is_watermarked_video_url(norm):
                            return norm, "origin_video_url"

                for key in SHOPEE_PRIORITY_KEYS_TIER2:
                    val = node.get(key)
                    if isinstance(val, str):
                        norm = _normalize_external_url(val)
                        if norm and not _is_watermarked_video_url(norm) and best_tier2 is None:
                            best_tier2 = (norm, "video_url")

            for key, child in node.items():
                lowered = str(key).lower()
                child_blocked = blocked or (
                    lowered in SHOPEE_BLACKLIST_JSON_KEYS
                    or "watermark" in lowered
                    or lowered.startswith("wm_")
                    or lowered.endswith("_wm")
                )
                hit = _walk(child, child_blocked)
                if hit is not None:
                    return hit

        elif isinstance(node, list):
            for child in node:
                hit = _walk(child, blocked)
                if hit is not None:
                    return hit

        elif isinstance(node, str) and not blocked and best_tier3 is None:
            norm = _normalize_external_url(node)
            if (
                norm
                and not _is_watermarked_video_url(norm)
                and any(
                    host in urlparse(norm).netloc.lower()
                    for host in ("cvf.shopee.vn", "sv.shopee.vn", "cf.shopee.vn", "mms", "vod.shopee")
                )
                and (".mp4" in norm.lower() or "/file/" in norm.lower() or "mms" in norm.lower())
            ):
                best_tier3 = (norm, "clean_cdn_url")

        return None

    tier1_hit = _walk(obj, in_blacklist)
    if tier1_hit is not None:
        return tier1_hit[0], tier1_hit[1], found_title, found_cover
    if best_tier2 is not None:
        return best_tier2[0], best_tier2[1], found_title, found_cover
    if best_tier3 is not None:
        return best_tier3[0], best_tier3[1], found_title, found_cover
    return None, None, found_title, found_cover


def _extract_shopee_from_html_state(body: str) -> tuple[str | None, str | None, str | None, str | None]:
    """Extract clean Shopee video fields from HTML JSON state, NEVER from og:video meta tags."""
    # Explicitly strip og:video / twitter:player meta tags before inspecting HTML!
    sanitized_html = META_VIDEO_TAG_RE.sub("", body[:400_000])

    # 1. Inspect JSON objects embedded inside <script> tags (__NEXT_DATA__, initial state, etc.)
    for script_content in SCRIPT_JSON_RE.findall(sanitized_html):
        stripped = script_content.strip()
        if not stripped:
            continue

        json_candidates: list[str] = []
        if stripped.startswith("{") and stripped.endswith("}"):
            json_candidates.append(stripped)
        elif "=" in stripped and ("origin_video_url" in stripped or "video_url" in stripped):
            brace_idx = stripped.find("{")
            last_brace = stripped.rfind("}")
            if brace_idx != -1 and last_brace > brace_idx:
                json_candidates.append(stripped[brace_idx : last_brace + 1].rstrip("; "))

        for candidate in json_candidates:
            try:
                parsed = json.loads(candidate)
            except json.JSONDecodeError:
                continue
            video_url, src_tag, title, cover = _search_shopee_json_for_clean_video(parsed)
            if video_url and src_tag:
                return video_url, f"shopee_state_{src_tag}", title, cover

    # 2. Fallback: look for explicit origin_video_url / video_url JSON properties in sanitized script body
    for key_pattern, tag in (
        (r'"origin_video_url"\s*:\s*"(https?://[^"]+)"', "shopee_state_origin_video_url"),
        (r'"video_url"\s*:\s*"(https?://[^"]+)"', "shopee_state_video_url"),
    ):
        for match in re.finditer(key_pattern, sanitized_html, re.IGNORECASE):
            norm = _normalize_external_url(match.group(1))
            if norm and not _is_watermarked_video_url(norm):
                return norm, tag, None, None

    # 3. Final clean-CDN scan on sanitized non-meta body (strictly rejecting _wm/watermark)
    for match in CLEAN_CDN_URL_RE.finditer(sanitized_html):
        norm = _normalize_external_url(match.group(0))
        if norm and not _is_watermarked_video_url(norm):
            return norm, "shopee_state_clean_cdn", None, None

    return None, None, None, None


async def _resolve_shopee_target(
    client: httpx.AsyncClient,
    target_url: str,
) -> tuple[str, str]:
    """Follow HTTP 3xx, universal-link redir, and HTML/JS redirects on short Shopee URLs."""
    current_url = target_url
    html_body = ""

    for _ in range(3):
        _ensure_public_url(current_url)
        resp = await client.get(
            current_url,
            headers={"Referer": "https://sv.shopee.vn/"},
            follow_redirects=True,
            timeout=10.0,
        )
        current_url = str(resp.url)
        html_body = resp.text[:400_000]

        parsed = urlparse(current_url)
        qs = parse_qs(parsed.query)
        next_hop: str | None = None
        if qs.get("redir"):
            next_hop = unquote(qs["redir"][0])
        elif not _extract_shopee_video_ids(current_url, html_body):
            meta_match = META_REFRESH_URL_RE.search(html_body)
            js_match = JS_REDIRECT_URL_RE.search(html_body)
            raw_hop = (
                meta_match.group(1) if meta_match else (js_match.group(1) if js_match else None)
            )
            if raw_hop:
                next_hop = _normalize_external_url(raw_hop, base=current_url)

        if next_hop and next_hop != current_url:
            _ensure_public_url(next_hop)
            current_url = next_hop
            continue
        break

    return current_url, html_body


async def _query_shopee_video_apis(
    client: httpx.AsyncClient,
    ids: dict[str, str],
) -> tuple[str | None, str | None, str | None, str | None]:
    endpoints: list[str] = []
    post_id = ids.get("post_id")
    video_id = ids.get("video_id")

    if post_id:
        endpoints.append(f"https://sv.shopee.vn/api/v1/feed/detail?post_id={quote(post_id)}")
    if video_id:
        endpoints.extend(
            [
                f"https://sv.shopee.vn/api/v1/video/detail?video_id={quote(video_id)}",
                f"https://sv.shopee.vn/api/v4/video/get_video_info?video_id={quote(video_id)}",
                f"https://shopee.vn/api/v4/video/get_video_info?video_id={quote(video_id)}",
            ]
        )
    elif post_id:
        endpoints.extend(
            [
                f"https://sv.shopee.vn/api/v1/video/detail?video_id={quote(post_id)}",
                f"https://shopee.vn/api/v4/video/get_video_info?video_id={quote(post_id)}",
            ]
        )

    api_headers = {
        "User-Agent": BROWSER_USER_AGENT,
        "Referer": "https://sv.shopee.vn/",
        "Accept": "application/json, text/plain, */*",
    }

    for endpoint in dict.fromkeys(endpoints):
        try:
            _ensure_public_url(endpoint)
            api_resp = await client.get(endpoint, headers=api_headers, timeout=6.0)
            if api_resp.status_code != 200:
                continue
            payload = api_resp.json()
            video_url, src_tag, title, cover = _search_shopee_json_for_clean_video(payload)
            if video_url and src_tag:
                return video_url, f"shopee_api_{src_tag}", title, cover
        except Exception as exc:
            logger.debug("Shopee API endpoint %s failed: %s", endpoint, exc)
            continue

    return None, None, None, None


async def _parse_shopee_video_no_watermark(
    client: httpx.AsyncClient,
    target_url: str,
) -> ParsedVideoMedia | None:
    resolved_url = target_url
    html_body = ""
    try:
        resolved_url, html_body = await _resolve_shopee_target(client, target_url)
    except Exception as exc:
        logger.warning("Shopee redirect/page fetch failed: %s", exc)
        return None

    ids = _extract_shopee_video_ids(resolved_url, html_body)
    logger.info(
        "Shopee video resolved url=%s extracted_ids=%s",
        resolved_url,
        ids,
    )

    state_url, state_src, state_title, state_cover = _extract_shopee_from_html_state(html_body)

    # Prefer Shopee JSON API when IDs exist (especially if HTML didn't yield origin_video_url)
    api_url: str | None = None
    api_src: str | None = None
    api_title: str | None = None
    api_cover: str | None = None
    if ids and state_src != "shopee_state_origin_video_url":
        api_url, api_src, api_title, api_cover = await _query_shopee_video_apis(client, ids)

    # Pick clean URL strictly from API or non-meta HTML JSON state (NEVER og:video!)
    final_url = api_url or state_url
    final_src = api_src or state_src

    og_title_match = OG_TITLE_RE.search(html_body)
    og_image_match = OG_IMAGE_RE.search(html_body)
    title = (
        api_title
        or state_title
        or (html.unescape(og_title_match.group(1)).strip() if og_title_match else None)
        or "Shopee Video Affiliate"
    )
    thumb = (
        api_cover
        or state_cover
        or (_normalize_external_url(og_image_match.group(1)) if og_image_match else None)
    )

    if not final_url or not final_src or _is_watermarked_video_url(final_url):
        return ParsedVideoMedia(
            title=title,
            thumbnail_url=thumb,
            video_url="",
            source="shopee_fallback",
            resolved_url=resolved_url,
        )

    return ParsedVideoMedia(
        title=title,
        thumbnail_url=thumb,
        video_url=final_url,
        source=final_src,
        resolved_url=resolved_url,
    )


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------


@router.post("/extract", response_model=VideoExtractResponse)
async def extract_video_no_watermark(
    payload: VideoExtractRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> VideoExtractResponse:
    """Extract watermark-free MP4 metadata from TikTok or Shopee Video (10 points)."""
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
        "User-Agent": BROWSER_USER_AGENT,
        "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.8",
    }

    title = "Video Shopee / TikTok"
    thumbnail_url: str | None = None
    download_url = raw_url
    proxy_download_url: str | None = None
    resolved_url = raw_url
    is_fallback = False
    is_watermark_free = False
    source = "fallback"
    notice: str | None = None

    async with httpx.AsyncClient(follow_redirects=True, headers=headers) as client:
        if platform == "tiktok":
            parsed = await _parse_tiktok_no_watermark(client, raw_url)
            if parsed and parsed.video_url and not _is_watermarked_video_url(parsed.video_url):
                title = parsed.title
                thumbnail_url = parsed.thumbnail_url
                download_url = parsed.video_url
                resolved_url = parsed.resolved_url
                source = parsed.source
                is_watermark_free = True
            else:
                is_fallback = True
                is_watermark_free = False
                source = "tiktok_fallback"
                title = "TikTok Video (Parser Fallback)"
                download_url = raw_url
                notice = (
                    "Nguồn TikTok hiện chưa trả về luồng không watermark; hệ thống đã chặn link "
                    "dính logo và giữ link gốc để bạn thử lại sau ít phút."
                )
        else:
            parsed_shopee = await _parse_shopee_video_no_watermark(client, raw_url)
            if parsed_shopee:
                title = parsed_shopee.title
                thumbnail_url = parsed_shopee.thumbnail_url
                resolved_url = parsed_shopee.resolved_url
                if (
                    parsed_shopee.video_url
                    and not _is_watermarked_video_url(parsed_shopee.video_url)
                ):
                    download_url = parsed_shopee.video_url
                    source = parsed_shopee.source
                    is_watermark_free = True
                else:
                    is_fallback = True
                    is_watermark_free = False
                    source = parsed_shopee.source
                    download_url = resolved_url
                    notice = (
                        "Shopee Video chưa mở luồng MP4 gốc (đã loại bỏ link og:video dính logo). "
                        "Bạn có thể mở link đích đã giải mã hoặc thử lại với link video trực tiếp."
                    )
            else:
                is_fallback = True
                is_watermark_free = False
                source = "shopee_fallback"
                download_url = resolved_url
                notice = (
                    "Shopee Video bảo vệ luồng MP4 trực tiếp qua Anti-bot; đã giải mã URL đích "
                    "an toàn."
                )

    if is_watermark_free and download_url.startswith(("http://", "https://")):
        filename = _sanitize_download_filename(title, platform)
        signed_token = create_download_proxy_token(download_url, platform, filename)
        proxy_download_url = f"/api/video/download?token={quote(signed_token, safe='')}"

    logger.info(
        "video.extract platform=%s source=%s is_watermark_free=%s is_fallback=%s resolved_url=%s download_url=%s",
        platform,
        source,
        is_watermark_free,
        is_fallback,
        resolved_url,
        download_url,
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
        proxy_download_url=proxy_download_url,
        original_url=raw_url,
        resolved_url=resolved_url,
        points_spent=cost,
        remaining_points=user.points_balance,
        is_fallback=is_fallback,
        is_watermark_free=is_watermark_free,
        source=source,
        notice=notice,
    )


@router.get("/download")
async def proxy_download_video(
    token: str | None = Query(default=None),
    url: HttpUrl | None = Query(default=None),
    platform: Literal["tiktok", "shopee_video", "other"] = Query(default="other"),
    filename: str | None = Query(default=None),
    credentials: HTTPAuthorizationCredentials | None = Depends(optional_bearer),
) -> StreamingResponse:
    """
    Stream clean MP4 from upstream CDN with browser User-Agent + Referer headers
    and Content-Disposition: attachment to bypass CDN 403 hotlink protection.
    """
    if token:
        target_url, resolved_platform, download_name = _decode_download_proxy_token(token)
    elif url is not None:
        if credentials is None or not credentials.credentials:
            raise UnauthorizedError("Vui lòng đăng nhập hoặc dùng token tải hợp lệ")
        try:
            decode_token(credentials.credentials)
        except ValueError as exc:
            raise UnauthorizedError("Token xác thực không hợp lệ") from exc
        target_url = str(url)
        resolved_platform = platform
        download_name = _sanitize_download_filename(filename, platform)
    else:
        raise AppError(
            "Thiếu tham số token hoặc url để tải video",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    _ensure_public_url(target_url)
    if _is_watermarked_video_url(target_url):
        raise AppError(
            "URL video đích chứa dấu hiệu watermark và đã bị chặn tải",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    cdn_headers = _build_cdn_headers(target_url, resolved_platform)
    client = httpx.AsyncClient(follow_redirects=True, timeout=60.0)
    try:
        req = client.build_request("GET", target_url, headers=cdn_headers)
        upstream = await client.send(req, stream=True)
    except httpx.HTTPError as exc:
        await client.aclose()
        logger.warning("Proxy download upstream error url=%s err=%s", target_url, exc)
        raise AppError(
            f"Không thể kết nối CDN tải video: {exc}",
            status_code=status.HTTP_502_BAD_GATEWAY,
        ) from exc

    if upstream.status_code >= 400:
        err_status = upstream.status_code
        await upstream.aclose()
        await client.aclose()
        logger.warning(
            "Proxy download upstream rejected status=%s url=%s referer=%s",
            err_status,
            target_url,
            cdn_headers.get("Referer"),
        )
        raise AppError(
            f"CDN nguồn trả về mã lỗi HTTP {err_status}",
            status_code=status.HTTP_502_BAD_GATEWAY,
        )

    media_type = (
        upstream.headers.get("content-type", "video/mp4").split(";")[0].strip()
        or "video/mp4"
    )
    utf8_name = quote(download_name, safe="")
    response_headers: dict[str, str] = {
        "Content-Disposition": (
            f'attachment; filename="{download_name}"; filename*=UTF-8\'\'{utf8_name}'
        ),
        "Cache-Control": "no-store",
    }
    if upstream.headers.get("content-length"):
        response_headers["Content-Length"] = upstream.headers["content-length"]

    async def _stream_body() -> AsyncIterator[bytes]:
        try:
            async for chunk in upstream.aiter_bytes(65_536):
                yield chunk
        finally:
            await upstream.aclose()
            await client.aclose()

    return StreamingResponse(
        _stream_body(),
        media_type=media_type,
        headers=response_headers,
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
