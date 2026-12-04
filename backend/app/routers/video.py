import asyncio
import html
import json
import logging
import re
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Any, Literal
from urllib.parse import parse_qs, quote, unquote, urljoin, urlparse

import httpx
from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import StreamingResponse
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
ALLOWED_VIDEO_DOWNLOAD_DOMAINS = (
    "susercontent.com",
    "shopee.vn",
    "shp.ee",
    "tiktokcdn.com",
    "tiktokcdn-us.com",
    "tiktokcdn-eu.com",
    "tiktokv.com",
    "tiktok.com",
    "tikwm.com",
    "byteoversea.com",
    "ibytedtos.com",
    "muscdn.com",
    "akamaized.net",
)
DESKTOP_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
MOBILE_USER_AGENT = (
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) "
    "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1"
)

OG_TITLE_RE = re.compile(
    r'<meta[^>]+property=["\']og:title["\'][^>]+content=["\']([^"\']+)["\']',
    re.IGNORECASE,
)
OG_IMAGE_RE = re.compile(
    r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\']+)["\']',
    re.IGNORECASE,
)
META_REFRESH_RE = re.compile(
    r'<meta[^>]+http-equiv=["\']refresh["\'][^>]+content=["\'][^"\']*url=([^"\'>;\s]+)',
    re.IGNORECASE,
)
META_OG_VIDEO_STRIP_RE = re.compile(
    r'<meta[^>]+(?:property|name)=["\'](?:og:video[^"\']*|twitter:player[^"\']*)["\'][^>]*>',
    re.IGNORECASE,
)
SCRIPT_JSON_RE = re.compile(
    r'<script[^>]+id=["\'](?:__NEXT_DATA__|__UNIVERSAL_DATA_FOR_REHYDRATION__|SIGI_STATE)["\']'
    r"[^>]*>(.*?)</script>",
    re.IGNORECASE | re.DOTALL,
)
STATE_ASSIGN_RE = re.compile(
    r"(?:window\.__INITIAL_STATE__|window\.__PRELOADED_STATE__|__NEXT_DATA__)\s*=\s*(\{.*?\})\s*;",
    re.IGNORECASE | re.DOTALL,
)
SHOPEE_PATH_ID_RE = re.compile(
    r"/(?:video|share-video|feed|item)/([A-Za-z0-9_-]{6,})(?:[/?#]|$)",
    re.IGNORECASE,
)
SHOPEE_JSON_ID_RE = re.compile(
    r'"(?P<key>video_?id|post_?id|feed_?id|media_?id)"\s*:\s*"?(?P<val>[A-Za-z0-9_-]{6,})"?',
    re.IGNORECASE,
)
SHOPEE_JSON_VIDEO_FIELD_RE = re.compile(
    r'"(?P<key>origin_?video_?url|originVideoUrl|original_video_url|video_?url|videoUrl|'
    r'play_?url|playUrl|playback_?url|playbackUrl)"\s*:\s*"(?P<url>https?:\\?/\\?/[^"]+)"',
    re.IGNORECASE,
)
CLEAN_SHOPEE_CDN_URL_RE = re.compile(
    r"https://(?:[^\s\"'<>\\]*(?:susercontent\.com|cvf\.shopee\.vn|sv\.shopee\.vn|"
    r"cf\.shopee\.vn|mms|vod\.shopee)[^\s\"'<>\\]*)",
    re.IGNORECASE,
)
SHOPEE_WM_SUFFIX_RE = re.compile(
    r"(?:\.160000\d+|_wm)(?=\.mp4(?:[?#]|$))",
    re.IGNORECASE,
)
WATERMARK_URL_RE = re.compile(
    r"(?:wmplay|download_?addr|(?:_wm|-wm)(?=[./?&#_-]|$)|"
    r"\.160000\d+(?=\.mp4(?:[?#]|$))|/wm/|watermarked|"
    r"(?:^|[?&])(?:wm|watermark|logo|is_wm)=1(?:&|$))",
    re.IGNORECASE,
)
NO_WATERMARK_PHRASE_RE = re.compile(
    r"(?:no[-_]?wm|no[-_]?watermark|watermark[-_]?free)",
    re.IGNORECASE,
)

SHOPEE_BLACKLIST_SUBSTRINGS = frozenset(
    {
        "ogvideo",
        "og:video",
        "wmvideo",
        "watermark",
        "sharevideo",
        "downloadurlwm",
        "wmurl",
        "twitter:player",
    }
)
SHOPEE_TIER1_KEYS = (
    "origin_video_url",
    "originVideoUrl",
    "original_video_url",
    "raw_video_url",
)
SHOPEE_TIER2_KEYS = (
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
# Internal Data & Schemas
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class ParsedVideo:
    title: str
    thumbnail_url: str | None
    video_url: str
    source: str
    resolved_url: str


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
# URL & Watermark Validation Helpers
# ---------------------------------------------------------------------------


def detect_video_platform(url: str) -> Literal["tiktok", "shopee_video", "other"]:
    host = (urlparse(url).hostname or "").lower()
    if "tiktok.com" in host:
        return "tiktok"
    if "shopee" in host or "shp.ee" in host:
        return "shopee_video"
    return "other"


def _is_watermarked_video_url(url: str) -> bool:
    """Return True if URL shows known watermarked stream markers or suffixes."""
    parsed = urlparse(url)
    target = f"{parsed.path}?{parsed.query}".lower()
    scrubbed = NO_WATERMARK_PHRASE_RE.sub("", target)
    return bool(WATERMARK_URL_RE.search(scrubbed))


def _normalize_external_url(raw: str, base: str | None = None) -> str | None:
    cleaned = (
        html.unescape(raw)
        .replace("\\u002F", "/")
        .replace("\\u0026", "&")
        .replace("\\/", "/")
        .strip()
    )
    if not cleaned:
        return None
    if cleaned.startswith("//"):
        cleaned = f"https:{cleaned}"
    elif cleaned.startswith("/") and base:
        cleaned = urljoin(base, cleaned)
    if not cleaned.startswith(("http://", "https://")):
        return None
    return cleaned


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


def _is_allowed_video_domain(hostname: str | None) -> bool:
    """Allowlist known TikTok/Shopee CDN domains to prevent open SSRF proxying."""
    if not hostname:
        return False
    host = hostname.lower().rstrip(".")
    return any(
        host == allowed or host.endswith(f".{allowed}")
        for allowed in ALLOWED_VIDEO_DOWNLOAD_DOMAINS
    )


def _is_direct_video_stream_url(url: str) -> bool:
    """Ensure URL points to an actual video file/stream rather than an HTML web page."""
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https"):
        return False
    host = (parsed.hostname or "").lower()
    path = parsed.path.lower()
    query = parsed.query.lower()

    if path.endswith((".mp4", ".mov", ".webm", ".m3u8")):
        return True
    if "mime_type=video" in query:
        return True
    media_cdn_hosts = (
        "susercontent.com",
        "cvf.shopee.vn",
        "cf.shopee.vn",
        "tikwm.com",
        "tiktokcdn",
        "byteoversea",
        "ibytedtos",
        "muscdn",
        "akamaized",
    )
    media_segments = ("/file/", "/vod/", "/mms/", "/video/media/", "/tos/", ".mp4")
    return bool(
        any(marker in host for marker in media_cdn_hosts)
        and any(seg in path for seg in media_segments)
    )


def _sanitize_download_filename(title: str, platform: str) -> str:
    ascii_name = _slugify_hashtag(title).lstrip("#")
    base = re.sub(r"[^A-Za-z0-9_-]", "", ascii_name)[:48]
    if not base or base == "SanDealShopee":
        return f"affiliatehub_{platform}.mp4"
    return f"{base}.mp4"


# ---------------------------------------------------------------------------
# CDN Header Helpers
# ---------------------------------------------------------------------------


def _build_cdn_headers(target_url: str, platform: str) -> dict[str, str]:
    host = (urlparse(target_url).hostname or "").lower()
    headers = {
        "User-Agent": MOBILE_USER_AGENT,
        "Accept": "*/*",
        "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.8",
    }
    if "tikwm.com" in host:
        headers["Referer"] = "https://www.tikwm.com/"
        headers["Origin"] = "https://www.tikwm.com"
    elif platform == "tiktok" or any(
        marker in host for marker in ("tiktok", "byteoversea", "muscdn", "ibytedtos")
    ):
        headers["Referer"] = "https://www.tiktok.com/"
        headers["Origin"] = "https://www.tiktok.com"
    elif platform == "shopee_video" or any(
        marker in host for marker in ("shopee", "shp.ee", "susercontent")
    ):
        headers["Referer"] = "https://sv.shopee.vn/"
        headers["Origin"] = "https://sv.shopee.vn"
    return headers


# ---------------------------------------------------------------------------
# TikTok No-Watermark Extractors
# ---------------------------------------------------------------------------


def _select_clean_ytdlp_format(info: dict[str, Any]) -> str | None:
    """Pick clean format from yt-dlp metadata, rejecting watermarked & download_addr."""
    formats = info.get("formats") or []
    ranked: list[tuple[tuple[int, int, int, float], str]] = []

    for fmt in formats:
        if not isinstance(fmt, dict):
            continue
        raw_url = fmt.get("url")
        if not isinstance(raw_url, str) or not raw_url.startswith(("http://", "https://")):
            continue

        note = str(fmt.get("format_note") or "").lower()
        fmt_id = str(fmt.get("format_id") or "").lower()
        fmt_label = str(fmt.get("format") or "").lower()
        meta_blob = f"{note} {fmt_id} {fmt_label}"

        if any(
            bad in meta_blob
            for bad in ("watermarked", "watermark", "download_addr", "downloadaddr")
        ):
            continue
        if _is_watermarked_video_url(raw_url):
            continue
        if fmt.get("vcodec") == "none":
            continue

        is_play_addr = 1 if ("play_addr" in meta_blob or fmt_id.startswith("play")) else 0
        has_audio = 1 if fmt.get("acodec") not in (None, "none") else 0
        height = int(fmt.get("height") or 0)
        tbr = float(fmt.get("tbr") or 0.0)
        ranked.append(((is_play_addr, has_audio, height, tbr), raw_url))

    if ranked:
        ranked.sort(key=lambda entry: entry[0], reverse=True)
        return ranked[0][1]

    top_url = info.get("url")
    if (
        isinstance(top_url, str)
        and top_url.startswith(("http://", "https://"))
        and not _is_watermarked_video_url(top_url)
    ):
        return top_url
    return None


async def _parse_tiktok_via_ytdlp(target_url: str) -> ParsedVideo | None:
    try:
        import yt_dlp  # type: ignore[import-untyped]
    except ImportError:
        return None

    def _run_extract() -> dict[str, Any] | None:
        ydl_opts = {
            "quiet": True,
            "no_warnings": True,
            "skip_download": True,
            "http_headers": {
                "User-Agent": DESKTOP_USER_AGENT,
                "Referer": "https://www.tiktok.com/",
            },
        }
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(target_url, download=False)
            return info if isinstance(info, dict) else None

    try:
        info = await asyncio.to_thread(_run_extract)
    except Exception as exc:
        logger.warning("TikTok yt-dlp fallback error: %s", exc)
        return None

    if not info:
        return None
    clean_url = _select_clean_ytdlp_format(info)
    if not clean_url:
        return None
    title = str(info.get("title") or "Video TikTok không logo").strip()
    thumb = _normalize_external_url(str(info.get("thumbnail") or ""))
    return ParsedVideo(
        title=title,
        thumbnail_url=thumb,
        video_url=clean_url,
        source="ytdlp_play_addr_clean",
        resolved_url=str(info.get("webpage_url") or target_url),
    )


def _extract_tiktok_from_web_html(body: str, resolved_url: str) -> ParsedVideo | None:
    """Parse TikTok web JSON state for playAddr/PlayAddr (strictly ignoring downloadAddr)."""
    for match in SCRIPT_JSON_RE.finditer(body):
        try:
            payload = json.loads(match.group(1))
        except json.JSONDecodeError:
            continue

        item_struct: dict[str, Any] | None = None
        scope = payload.get("__DEFAULT_SCOPE__") if isinstance(payload, dict) else None
        if isinstance(scope, dict):
            detail = scope.get("webapp.video-detail")
            if isinstance(detail, dict):
                item_info = detail.get("itemInfo")
                if isinstance(item_info, dict) and isinstance(item_info.get("itemStruct"), dict):
                    item_struct = item_info["itemStruct"]

        if item_struct is None and isinstance(payload, dict):
            item_module = payload.get("ItemModule")
            if isinstance(item_module, dict) and item_module:
                first_item = next(iter(item_module.values()), None)
                if isinstance(first_item, dict):
                    item_struct = first_item

        if not item_struct:
            continue

        video_obj = item_struct.get("video")
        if not isinstance(video_obj, dict):
            continue

        candidates: list[str] = []
        for entry in video_obj.get("bitrateInfo") or []:
            if not isinstance(entry, dict):
                continue
            play_addr_obj = entry.get("PlayAddr") or entry.get("playAddr")
            if isinstance(play_addr_obj, dict):
                for raw_u in play_addr_obj.get("UrlList") or []:
                    if isinstance(raw_u, str):
                        candidates.append(raw_u)

        play_addr = video_obj.get("playAddr")
        if isinstance(play_addr, str):
            candidates.append(play_addr)
        elif isinstance(play_addr, dict):
            for raw_u in play_addr.get("UrlList") or []:
                if isinstance(raw_u, str):
                    candidates.append(raw_u)

        for raw_candidate in candidates:
            normalized = _normalize_external_url(raw_candidate)
            if normalized and not _is_watermarked_video_url(normalized):
                title = str(item_struct.get("desc") or "Video TikTok không logo").strip()
                thumb = _normalize_external_url(
                    str(video_obj.get("originCover") or video_obj.get("cover") or "")
                )
                return ParsedVideo(
                    title=title,
                    thumbnail_url=thumb,
                    video_url=normalized,
                    source="tiktok_web_play_addr",
                    resolved_url=resolved_url,
                )
    return None


async def _parse_tiktok_no_watermark(
    client: httpx.AsyncClient,
    target_url: str,
) -> ParsedVideo | None:
    """Resolve no-watermark TikTok stream prioritizing hdplay -> play, never wmplay/downloadAddr."""
    try:
        resp = await client.get(
            f"https://www.tikwm.com/api/?url={quote(target_url, safe='')}&hd=1",
            headers={"Referer": "https://www.tikwm.com/", "Accept": "application/json"},
            timeout=10.0,
        )
        if resp.status_code == 200:
            payload = resp.json()
            if payload.get("code") == 0 and isinstance(payload.get("data"), dict):
                data = payload["data"]
                title = str(data.get("title") or "Video TikTok không logo").strip()
                cover = _normalize_external_url(
                    str(data.get("origin_cover") or data.get("cover") or ""),
                    base="https://www.tikwm.com",
                )
                # MUST prefer hdplay -> play; strictly ignore wmplay/downloadAddr
                for key, source_name in (("hdplay", "tikwm_hdplay"), ("play", "tikwm_play")):
                    raw_media = data.get(key)
                    if not isinstance(raw_media, str):
                        continue
                    candidate = _normalize_external_url(raw_media, base="https://www.tikwm.com")
                    if candidate and not _is_watermarked_video_url(candidate):
                        return ParsedVideo(
                            title=title,
                            thumbnail_url=cover,
                            video_url=candidate,
                            source=source_name,
                            resolved_url=target_url,
                        )
    except Exception as exc:
        logger.warning("TikWM API error, falling back: %s", exc)

    ytdlp_result = await _parse_tiktok_via_ytdlp(target_url)
    if ytdlp_result is not None:
        return ytdlp_result

    try:
        web_resp = await client.get(
            target_url,
            headers={"Referer": "https://www.tiktok.com/"},
            follow_redirects=True,
            timeout=10.0,
        )
        if web_resp.status_code == 200:
            return _extract_tiktok_from_web_html(web_resp.text[:500_000], str(web_resp.url))
    except Exception as exc:
        logger.warning("TikTok HTML state fallback error: %s", exc)

    return None


# ---------------------------------------------------------------------------
# Shopee Video No-Watermark Extractors
# ---------------------------------------------------------------------------


def _extract_shopee_video_ids(resolved_url: str, body: str) -> dict[str, str]:
    ids: dict[str, str] = {}
    parsed = urlparse(resolved_url)
    query = parse_qs(parsed.query)

    for q_key, target_key in (
        ("post_id", "post_id"),
        ("postId", "post_id"),
        ("feed_id", "post_id"),
        ("feedId", "post_id"),
        ("video_id", "video_id"),
        ("videoId", "video_id"),
        ("media_id", "video_id"),
        ("id", "video_id"),
    ):
        vals = query.get(q_key)
        if vals and vals[0].strip():
            ids.setdefault(target_key, vals[0].strip())

    path_match = SHOPEE_PATH_ID_RE.search(parsed.path)
    if path_match:
        ids.setdefault("post_id", path_match.group(1))
        ids.setdefault("video_id", path_match.group(1))

    for match in SHOPEE_JSON_ID_RE.finditer(body):
        raw_key = match.group("key").lower()
        val = match.group("val").strip()
        if "post" in raw_key or "feed" in raw_key:
            ids.setdefault("post_id", val)
        else:
            ids.setdefault("video_id", val)

    return ids


def _is_shopee_cdn_host(url: str) -> bool:
    host = (urlparse(url).hostname or "").lower()
    return "susercontent.com" in host or "cvf.shopee.vn" in host


def _build_stripped_shopee_clean_url(raw_url: str) -> str | None:
    if not _is_shopee_cdn_host(raw_url):
        return None
    if not SHOPEE_WM_SUFFIX_RE.search(raw_url):
        return None
    stripped = SHOPEE_WM_SUFFIX_RE.sub("", raw_url)
    return stripped if stripped != raw_url else None


async def _resolve_clean_shopee_cdn_url(
    client: httpx.AsyncClient,
    raw_url: str,
) -> tuple[str, bool]:
    """Strip .160000xx / _wm suffix on Shopee CDN URLs and verify clean MP4 via HEAD."""
    candidate_clean = _build_stripped_shopee_clean_url(raw_url)
    if not candidate_clean:
        is_clean = not _is_watermarked_video_url(raw_url)
        logger.info(f"Shopee extracted raw_url={raw_url} clean_url={raw_url}")
        return raw_url, is_clean

    _ensure_public_url(candidate_clean)
    head_headers = {
        "User-Agent": MOBILE_USER_AGENT,
        "Referer": "https://sv.shopee.vn/",
    }
    clean_url = raw_url
    is_clean = False
    try:
        head_resp = await client.head(
            candidate_clean,
            headers=head_headers,
            follow_redirects=True,
            timeout=6.0,
        )
        ctype = head_resp.headers.get("content-type", "").lower()
        if head_resp.status_code == 200 and "video/mp4" in ctype:
            clean_url = candidate_clean
            is_clean = True
    except Exception as exc:
        logger.warning("Shopee clean URL HEAD probe error (%s): %s", candidate_clean, exc)

    logger.info(f"Shopee extracted raw_url={raw_url} clean_url={clean_url}")
    return clean_url, is_clean


def _shopee_candidate_wm_penalty(url: str) -> int | None:
    """Return 0 for clean URLs, 1 for probeable Shopee CDN suffixes, else None."""
    if not _is_watermarked_video_url(url):
        return 0
    if _build_stripped_shopee_clean_url(url) is not None:
        return 1
    return None


def _walk_shopee_json_candidates(
    node: Any,
    candidates: list[tuple[int, int, str, str]],
    metadata: dict[str, str],
) -> None:
    if isinstance(node, dict):
        for key, value in node.items():
            lowered_key = str(key).lower()
            normalized_key = lowered_key.replace("_", "").replace("-", "")
            if any(bad in normalized_key for bad in SHOPEE_BLACKLIST_SUBSTRINGS):
                continue

            if isinstance(value, str):
                if lowered_key in ("title", "caption", "desc", "description") and value.strip():
                    metadata.setdefault("title", value.strip())
                elif lowered_key in ("cover", "cover_url", "thumb_url", "thumbnail"):
                    norm_cover = _normalize_external_url(value)
                    if norm_cover:
                        metadata.setdefault("thumbnail_url", norm_cover)
                else:
                    norm_url = _normalize_external_url(value)
                    if norm_url:
                        penalty = _shopee_candidate_wm_penalty(norm_url)
                        if penalty is None:
                            continue
                        if key in SHOPEE_TIER1_KEYS:
                            candidates.append((penalty, 1, f"origin_video_url:{key}", norm_url))
                        elif key in SHOPEE_TIER2_KEYS:
                            candidates.append((penalty, 2, f"video_url:{key}", norm_url))
                        elif CLEAN_SHOPEE_CDN_URL_RE.match(norm_url):
                            candidates.append((penalty, 3, "clean_cdn_url", norm_url))
            elif isinstance(value, (dict, list)):
                _walk_shopee_json_candidates(value, candidates, metadata)
    elif isinstance(node, list):
        for item in node:
            _walk_shopee_json_candidates(item, candidates, metadata)


def _extract_clean_shopee_from_json_payload(
    payload: Any,
    source_prefix: str,
) -> tuple[str | None, str | None, str | None, str | None, int, int]:
    candidates: list[tuple[int, int, str, str]] = []
    metadata: dict[str, str] = {}
    _walk_shopee_json_candidates(payload, candidates, metadata)
    if not candidates:
        return None, None, metadata.get("title"), metadata.get("thumbnail_url"), 99, 99
    candidates.sort(key=lambda item: (item[0], item[1]))
    penalty, tier, field_hint, raw_url = candidates[0]
    source_name = f"{source_prefix}_{field_hint.split(':', maxsplit=1)[0]}"
    return (
        raw_url,
        source_name,
        metadata.get("title"),
        metadata.get("thumbnail_url"),
        tier,
        penalty,
    )


def _extract_shopee_from_html_state(body: str) -> tuple[str | None, str | None, int, int]:
    """Inspect Shopee HTML JSON state/regex for origin URLs while excluding og:video meta."""
    ranked_matches: list[tuple[int, int, str, str]] = []

    for pattern in (SCRIPT_JSON_RE, STATE_ASSIGN_RE):
        for match in pattern.finditer(body):
            try:
                parsed_json = json.loads(match.group(1))
            except json.JSONDecodeError:
                continue
            raw_url, source_name, _, _, tier, penalty = _extract_clean_shopee_from_json_payload(
                parsed_json, "shopee_state"
            )
            if raw_url and source_name:
                ranked_matches.append((penalty, tier, source_name, raw_url))

    # Strip <meta og:video / twitter:player> tags strictly before scanning inline JS text
    scrubbed_html = META_OG_VIDEO_STRIP_RE.sub("", body)
    for match in SHOPEE_JSON_VIDEO_FIELD_RE.finditer(scrubbed_html):
        raw_url = _normalize_external_url(match.group("url"))
        if not raw_url:
            continue
        penalty = _shopee_candidate_wm_penalty(raw_url)
        if penalty is None:
            continue
        key_name = match.group("key").lower()
        tier = 1 if "origin" in key_name else 2
        tag = "shopee_state_origin_video_url" if tier == 1 else "shopee_state_video_url"
        ranked_matches.append((penalty, tier, tag, raw_url))

    for match in CLEAN_SHOPEE_CDN_URL_RE.finditer(scrubbed_html):
        raw_url = _normalize_external_url(match.group(0))
        if not raw_url:
            continue
        penalty = _shopee_candidate_wm_penalty(raw_url)
        if penalty is not None and any(
            ext in raw_url.lower() for ext in (".mp4", "/file/", "/vod/", "mms")
        ):
            ranked_matches.append((penalty, 3, "shopee_state_clean_cdn_url", raw_url))

    if not ranked_matches:
        return None, None, 99, 99

    ranked_matches.sort(key=lambda item: (item[0], item[1]))
    best_penalty, best_tier, best_source, best_url = ranked_matches[0]
    return best_url, best_source, best_tier, best_penalty


async def _query_shopee_video_apis(
    client: httpx.AsyncClient,
    ids: dict[str, str],
) -> tuple[str | None, str | None, str | None, str | None]:
    post_or_video = ids.get("post_id") or ids.get("video_id")
    video_or_post = ids.get("video_id") or ids.get("post_id")
    if not post_or_video:
        return None, None, None, None

    vid_param = quote(video_or_post or post_or_video)
    endpoints = list(
        dict.fromkeys(
            [
                f"https://sv.shopee.vn/api/v1/feed/detail?post_id={quote(post_or_video)}",
                f"https://sv.shopee.vn/api/v1/video/detail?video_id={vid_param}",
                f"https://sv.shopee.vn/api/v4/video/get_video_info?video_id={vid_param}",
                f"https://shopee.vn/api/v4/video/get_video_info?video_id={vid_param}",
            ]
        )
    )
    api_headers = {
        "User-Agent": MOBILE_USER_AGENT,
        "Referer": "https://sv.shopee.vn/",
        "Accept": "application/json",
    }

    for api_url in endpoints:
        try:
            _ensure_public_url(api_url)
            resp = await client.get(
                api_url,
                headers=api_headers,
                follow_redirects=True,
                timeout=6.0,
            )
            if resp.status_code != 200:
                continue
            payload = resp.json()
            raw_url, source_name, api_title, api_thumb, _, _ = (
                _extract_clean_shopee_from_json_payload(payload, "shopee_api")
            )
            if raw_url:
                return raw_url, source_name, api_title, api_thumb
        except Exception:
            continue

    return None, None, None, None


async def _resolve_shopee_target(
    client: httpx.AsyncClient,
    target_url: str,
) -> tuple[str, str]:
    """Follow HTTP redirects (allow_redirects=True) using mobile browser headers."""
    current_url = target_url
    last_body = ""
    headers = {
        "User-Agent": MOBILE_USER_AGENT,
        "Referer": "https://sv.shopee.vn/",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.8",
    }

    for _ in range(3):
        _ensure_public_url(current_url)
        resp = await client.get(
            current_url,
            headers=headers,
            follow_redirects=True,
            timeout=10.0,
        )
        current_url = str(resp.url)
        last_body = resp.text[:400_000]

        parsed = urlparse(current_url)
        redir_values = parse_qs(parsed.query).get("redir")
        if redir_values and redir_values[0].startswith(("http://", "https://")):
            current_url = unquote(redir_values[0])
            continue

        refresh_match = META_REFRESH_RE.search(last_body)
        if refresh_match:
            next_url = _normalize_external_url(refresh_match.group(1), base=current_url)
            if next_url and next_url != current_url:
                current_url = next_url
                continue
        break

    return current_url, last_body


async def _parse_shopee_video_no_watermark(
    client: httpx.AsyncClient,
    target_url: str,
) -> tuple[ParsedVideo | None, str, str, str | None]:
    """Resolve Shopee short link with mobile UA, extract JSON/API stream, probe clean CDN."""
    resolved_url = target_url
    title = "Shopee Video Affiliate"
    thumb: str | None = None

    try:
        resolved_url, body = await _resolve_shopee_target(client, target_url)
        title_match = OG_TITLE_RE.search(body)
        image_match = OG_IMAGE_RE.search(body)
        if title_match:
            title = html.unescape(title_match.group(1)).strip() or title
        if image_match:
            thumb = html.unescape(image_match.group(1)).strip()

        state_url, state_source, state_tier, state_penalty = _extract_shopee_from_html_state(body)
        if state_url and state_source and state_tier == 1 and state_penalty == 0:
            clean_url, _ = await _resolve_clean_shopee_cdn_url(client, state_url)
            return (
                ParsedVideo(
                    title=title,
                    thumbnail_url=thumb,
                    video_url=clean_url,
                    source=state_source,
                    resolved_url=resolved_url,
                ),
                resolved_url,
                title,
                thumb,
            )

        ids = _extract_shopee_video_ids(resolved_url, body)
        api_url, api_source, api_title, api_thumb = await _query_shopee_video_apis(client, ids)
        if api_url and api_source:
            clean_url, is_clean = await _resolve_clean_shopee_cdn_url(client, api_url)
            chosen_source = (
                f"{api_source}_stripped" if is_clean and clean_url != api_url else api_source
            )
            return (
                ParsedVideo(
                    title=api_title or title,
                    thumbnail_url=api_thumb or thumb,
                    video_url=clean_url,
                    source=chosen_source,
                    resolved_url=resolved_url,
                ),
                resolved_url,
                api_title or title,
                api_thumb or thumb,
            )

        if state_url and state_source:
            clean_url, is_clean = await _resolve_clean_shopee_cdn_url(client, state_url)
            chosen_source = (
                f"{state_source}_stripped" if is_clean and clean_url != state_url else state_source
            )
            return (
                ParsedVideo(
                    title=title,
                    thumbnail_url=thumb,
                    video_url=clean_url,
                    source=chosen_source,
                    resolved_url=resolved_url,
                ),
                resolved_url,
                title,
                thumb,
            )
    except Exception as exc:
        logger.warning("Shopee Video parser fallback triggered: %s", exc)

    logger.info(f"Shopee extracted raw_url={target_url} clean_url={resolved_url}")
    return None, resolved_url, title, thumb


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
    headers = {"User-Agent": DESKTOP_USER_AGENT}

    title = "Video Shopee / TikTok"
    thumbnail_url: str | None = None
    download_url = raw_url
    resolved_url = raw_url
    proxy_download_url: str | None = None
    is_fallback = False
    is_watermark_free = False
    source = "fallback"
    notice: str | None = None

    async with httpx.AsyncClient(follow_redirects=True, headers=headers) as client:
        if platform == "tiktok":
            parsed = await _parse_tiktok_no_watermark(client, raw_url)
            if parsed is None or not _is_direct_video_stream_url(parsed.video_url):
                raise AppError(
                    "Không thể bóc tách link video MP4 trực tiếp từ TikTok "
                    "(API có thể đang giới hạn tốc độ hoặc video riêng tư). "
                    "Điểm của bạn chưa bị trừ.",
                    status_code=422,
                    code="VIDEO_EXTRACT_FAILED",
                )
            title = parsed.title
            thumbnail_url = parsed.thumbnail_url
            download_url = parsed.video_url
            resolved_url = parsed.resolved_url
            source = parsed.source
            is_watermark_free = not _is_watermarked_video_url(download_url)
        else:
            parsed_shopee, resolved_url, sp_title, sp_thumb = (
                await _parse_shopee_video_no_watermark(client, raw_url)
            )
            if parsed_shopee is None or not _is_direct_video_stream_url(parsed_shopee.video_url):
                raise AppError(
                    "Không thể bóc tách link file MP4 trực tiếp từ Shopee Video "
                    "(Shopee có thể đang chặn Anti-bot hoặc link không phải video). "
                    "Điểm của bạn chưa bị trừ.",
                    status_code=422,
                    code="VIDEO_EXTRACT_FAILED",
                )
            title = sp_title
            thumbnail_url = sp_thumb
            download_url = parsed_shopee.video_url
            source = parsed_shopee.source
            is_watermark_free = not _is_watermarked_video_url(download_url)
            if not is_watermark_free:
                is_fallback = True
                notice = (
                    "CDN Shopee Video chưa cho phép tải bản không hậu tố watermark "
                    "(HEAD probe không trả về 200 video/mp4); hệ thống trả link MP4 dự phòng."
                )

    safe_name = _sanitize_download_filename(title, platform)
    proxy_download_url = (
        f"/api/video/download?url={quote(download_url, safe='')}"
        f"&filename={quote(safe_name, safe='')}"
    )

    logger.info(
        "video.extract platform=%s source=%s clean=%s fallback=%s resolved=%s media=%s",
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
async def proxy_download_clean_video(
    url: HttpUrl | None = Query(default=None),
    filename: str = Query(default="affiliate_video.mp4"),
) -> StreamingResponse:
    """Proxy-stream direct MP4 video with mobile User-Agent, SSRF allowlist & attachment."""
    if url is None:
        raise AppError(
            "Thiếu tham số url video cần tải",
            status_code=status.HTTP_400_BAD_REQUEST,
            code="MISSING_VIDEO_URL",
        )

    target_url = str(url)
    resolved_platform = detect_video_platform(target_url)
    resolved_name = filename or "affiliate_video.mp4"

    _ensure_public_url(target_url)
    target_host = urlparse(target_url).hostname
    if not _is_allowed_video_domain(target_host):
        raise AppError(
            "Domain tải video không nằm trong danh sách cho phép (SSRF protection)",
            status_code=status.HTTP_400_BAD_REQUEST,
            code="DISALLOWED_VIDEO_DOMAIN",
        )

    cdn_headers = _build_cdn_headers(target_url, resolved_platform)
    client = httpx.AsyncClient(follow_redirects=True, timeout=60.0)
    stream_ctx = client.stream("GET", target_url, headers=cdn_headers)

    try:
        upstream = await stream_ctx.__aenter__()
    except httpx.HTTPError as exc:
        await client.aclose()
        raise AppError(
            f"Không thể kết nối CDN video nguồn: {exc}",
            status_code=status.HTTP_502_BAD_GATEWAY,
        ) from exc

    final_url_obj = getattr(upstream, "url", None)
    if final_url_obj and str(final_url_obj).startswith(("http://", "https://")):
        _ensure_public_url(str(final_url_obj))

    if upstream.status_code >= 400:
        err_status = upstream.status_code
        await stream_ctx.__aexit__(None, None, None)
        await client.aclose()
        logger.warning("video.download cdn_error status=%s url=%s", err_status, target_url)
        raise AppError(
            f"CDN nguồn từ chối tải xuống (HTTP {err_status})",
            status_code=status.HTTP_502_BAD_GATEWAY,
        )

    content_length = upstream.headers.get("content-length")

    async def _iter_chunks() -> AsyncIterator[bytes]:
        try:
            async for chunk in upstream.aiter_bytes(chunk_size=65_536):
                yield chunk
        finally:
            await stream_ctx.__aexit__(None, None, None)
            await client.aclose()

    cleaned_name = re.sub(r"[^A-Za-z0-9._-]", "_", resolved_name).strip("._")
    if not cleaned_name:
        cleaned_name = "affiliate_video.mp4"
    elif not cleaned_name.lower().endswith(".mp4"):
        cleaned_name = f"{cleaned_name}.mp4"

    response_headers = {
        "Content-Disposition": f'attachment; filename="{cleaned_name}"',
        "Cache-Control": "no-store",
    }
    if content_length:
        response_headers["Content-Length"] = content_length

    logger.info(
        "video.download streaming platform=%s filename=%s target=%s",
        resolved_platform,
        cleaned_name,
        target_url,
    )
    return StreamingResponse(
        _iter_chunks(),
        media_type="video/mp4",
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
