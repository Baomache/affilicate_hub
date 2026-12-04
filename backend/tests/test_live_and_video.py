import uuid
from collections.abc import AsyncGenerator
from datetime import UTC, datetime
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.database import get_db
from app.main import app
from app.models.live import LiveCartItem, LiveSession
from app.models.user import User
from app.routers.auth import get_current_user, require_vip
from app.routers.video import (
    ParsedVideo,
    _parse_tiktok_no_watermark,
    _select_clean_ytdlp_format,
)


def _make_user(*, points: int = 10_000, is_vip: bool = False) -> User:
    return User(
        id=uuid.uuid4(),
        email="creator@example.com",
        full_name="Creator",
        password_hash=None,
        points_balance=points,
        vip_expires_at=datetime(2099, 1, 1, tzinfo=UTC) if is_vip else None,
        created_at=datetime.now(UTC),
    )


@pytest.mark.asyncio
async def test_live_session_and_bulk_items_crud() -> None:
    user = _make_user()
    session_id = uuid.uuid4()
    session_obj = LiveSession(
        id=session_id,
        user_id=user.id,
        title="Mega Live 20h",
        platform="shopee",
        is_active=True,
        created_at=datetime.now(UTC),
    )
    session_obj.items = []

    mock_db = AsyncMock()
    mock_db.execute = AsyncMock()
    mock_db.add = MagicMock()
    mock_db.flush = AsyncMock()
    mock_db.scalar = AsyncMock(side_effect=[session_obj, session_obj, None])

    async def fake_refresh(obj: LiveCartItem) -> None:
        if getattr(obj, "id", None) is None:
            obj.id = uuid.uuid4()
        if getattr(obj, "created_at", None) is None:
            obj.created_at = datetime.now(UTC)

    mock_db.refresh = AsyncMock(side_effect=fake_refresh)

    async def override_db() -> AsyncGenerator[AsyncMock, None]:
        yield mock_db

    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_current_user] = lambda: user

    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
            s_resp = await ac.post(
                "/api/live/sessions",
                json={"title": "Mega Live 20h", "platform": "shopee"},
            )
            assert s_resp.status_code == 201
            assert s_resp.json()["title"] == "Mega Live 20h"

            i_resp = await ac.post(
                "/api/live/items",
                json={
                    "session_id": str(session_id),
                    "urls": [
                        "https://shopee.vn/Ao-Thun-Nam-i.12345.67890?utm_source=fb",
                        "https://shopee.vn/product/999/888",
                    ],
                    "default_sale_price_note": "99k Flash Sale",
                },
            )
            assert i_resp.status_code == 201
            items = i_resp.json()
            assert len(items) == 2
            assert items[0]["shop_id"] == "12345"
            assert items[0]["item_id"] == "67890"
            assert "?" not in items[0]["product_url"]
            assert items[0]["sort_order"] == 0
            assert items[1]["sort_order"] == 1
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_live_script_vip_only() -> None:
    vip_user = _make_user(is_vip=True)
    free_user = _make_user(is_vip=False)

    mock_db = AsyncMock()

    async def override_db() -> AsyncGenerator[AsyncMock, None]:
        yield mock_db

    app.dependency_overrides[get_db] = override_db
    try:
        # Non-VIP user blocked by require_vip -> get_current_user returning free user
        app.dependency_overrides[get_current_user] = lambda: free_user
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
            denied = await ac.post(
                "/api/live/script",
                json={
                    "product_name": "Son kem lì",
                    "original_price_vnd": 250_000,
                    "sale_price_vnd": 149_000,
                    "voucher_count": 20,
                },
            )
            assert denied.status_code == 403

        app.dependency_overrides[require_vip] = lambda: vip_user
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
            ok = await ac.post(
                "/api/live/script",
                json={
                    "product_name": "Son kem lì",
                    "original_price_vnd": 250_000,
                    "sale_price_vnd": 149_000,
                    "voucher_count": 20,
                },
            )
            assert ok.status_code == 200
            data = ok.json()
            assert data["discount_percent"] == 40
            assert len(data["segments"]) == 3
            assert len(data["pinned_comments"]) == 3
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_video_extract_with_fallback_and_caption() -> None:
    user = _make_user(points=10_000, is_vip=False)
    mock_db = AsyncMock()
    mock_db.scalar = AsyncMock(return_value=user)
    mock_db.add = MagicMock()
    mock_db.flush = AsyncMock()

    async def override_db() -> AsyncGenerator[AsyncMock, None]:
        yield mock_db

    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_current_user] = lambda: user

    try:
        parsed_tiktok = ParsedVideo(
            title="Video Review Hot",
            thumbnail_url="https://cdn.example/cover.jpg",
            video_url="https://cdn.example/no-wm.mp4",
            source="tikwm_hdplay",
            resolved_url="https://www.tiktok.com/@creator/video/7123456789",
        )
        with patch(
            "app.routers.video._parse_tiktok_no_watermark",
            AsyncMock(return_value=parsed_tiktok),
        ):
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
                ext = await ac.post(
                    "/api/video/extract",
                    json={"url": "https://www.tiktok.com/@creator/video/7123456789"},
                )
                assert ext.status_code == 200
                body = ext.json()
                assert body["platform"] == "tiktok"
                assert body["download_url"] == "https://cdn.example/no-wm.mp4"
                assert body["is_watermark_free"] is True
                assert body["source"] == "tikwm_hdplay"
                assert body["proxy_download_url"].startswith("/api/video/download?url=")
                assert body["points_spent"] == 10
                assert body["remaining_points"] == 9990

                cap = await ac.post(
                    "/api/video/caption",
                    json={
                        "product_name": "Quạt mini cầm tay",
                        "highlights": "Pin trâu 10 tiếng, gió mát 3 cấp độ",
                        "tone": "review",
                    },
                )
                assert cap.status_code == 200
                cap_data = cap.json()
                assert len(cap_data["titles"]) == 3
                assert "#ShopeeVideo" in cap_data["hashtags"]
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_tiktok_prefers_hdplay_and_never_uses_wmplay() -> None:
    mock_client = AsyncMock()
    tikwm_ok = MagicMock()
    tikwm_ok.status_code = 200
    tikwm_ok.json.return_value = {
        "code": 0,
        "data": {
            "title": "Clip Khong Logo",
            "cover": "https://cdn.example/cover.jpg",
            "wmplay": "https://cdn.example/wmplay.mp4",
            "play": "https://cdn.example/sd_play.mp4",
            "hdplay": "/video/media/hdplay/999.mp4",
        },
    }
    mock_client.get = AsyncMock(return_value=tikwm_ok)

    result = await _parse_tiktok_no_watermark(
        mock_client, "https://www.tiktok.com/@user/video/999"
    )
    assert result is not None
    assert result.video_url == "https://www.tikwm.com/video/media/hdplay/999.mp4"
    assert result.source == "tikwm_hdplay"

    # When only wmplay & downloadAddr exist, both must be rejected
    tikwm_wm_only = MagicMock()
    tikwm_wm_only.status_code = 200
    tikwm_wm_only.json.return_value = {
        "code": 0,
        "data": {
            "title": "Only Watermarked",
            "wmplay": "https://cdn.example/wmplay.mp4",
        },
    }
    web_html_only_download_addr = MagicMock()
    web_html_only_download_addr.status_code = 200
    web_html_only_download_addr.url = "https://www.tiktok.com/@user/video/999"
    web_html_only_download_addr.text = (
        '<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__">'
        '{"__DEFAULT_SCOPE__":{"webapp.video-detail":{"itemInfo":{"itemStruct":'
        '{"video":{"downloadAddr":"https://cdn.example/watermarked_dl.mp4"}}}}}}'
        "</script>"
    )
    mock_client.get = AsyncMock(side_effect=[tikwm_wm_only, web_html_only_download_addr])

    with patch("app.routers.video._parse_tiktok_via_ytdlp", AsyncMock(return_value=None)):
        rejected = await _parse_tiktok_no_watermark(
            mock_client, "https://www.tiktok.com/@user/video/999"
        )
    assert rejected is None


def test_ytdlp_selector_excludes_watermarked_formats() -> None:
    info = {
        "formats": [
            {
                "format_id": "download_addr-1080",
                "format_note": "watermarked",
                "url": "https://cdn.example/wm_1080.mp4",
                "height": 1080,
                "vcodec": "h264",
                "acodec": "aac",
                "tbr": 3000,
            },
            {
                "format_id": "play_addr-720",
                "format_note": "Direct video",
                "url": "https://cdn.example/clean_720.mp4",
                "height": 720,
                "vcodec": "h264",
                "acodec": "aac",
                "tbr": 1500,
            },
        ]
    }
    assert _select_clean_ytdlp_format(info) == "https://cdn.example/clean_720.mp4"


@pytest.mark.asyncio
async def test_shopee_video_follows_redirect_calls_api_and_blocks_og_video() -> None:
    user = _make_user(points=500, is_vip=True)
    mock_db = AsyncMock()
    mock_db.scalar = AsyncMock(return_value=user)
    mock_db.add = MagicMock()
    mock_db.flush = AsyncMock()

    async def override_db() -> AsyncGenerator[AsyncMock, None]:
        yield mock_db

    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_current_user] = lambda: user

    short_page = MagicMock()
    short_page.status_code = 200
    short_page.url = "https://sv.shopee.vn/share-video?post_id=88776655"
    short_page.text = (
        '<html><head>'
        '<meta property="og:title" content="Deal Shopee Cực Hot">'
        '<meta property="og:image" content="https://cvf.shopee.vn/img/cover.jpg">'
        '<meta property="og:video" content="https://cvf.shopee.vn/file/bad_og_wm.mp4">'
        "</head><body></body></html>"
    )
    api_detail = MagicMock()
    api_detail.status_code = 200
    api_detail.json.return_value = {
        "data": {
            "wm_video_url": "https://cvf.shopee.vn/file/bad_wm.mp4",
            "origin_video_url": "https://cvf.shopee.vn/file/clean_origin.mp4",
        }
    }

    try:
        mock_http = AsyncMock()
        mock_http.get = AsyncMock(side_effect=[short_page, api_detail])
        mock_http.__aenter__ = AsyncMock(return_value=mock_http)
        mock_http.__aexit__ = AsyncMock(return_value=False)

        with patch("app.routers.video.httpx.AsyncClient", return_value=mock_http):
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
                res = await ac.post(
                    "/api/video/extract",
                    json={"url": "https://vn.shp.ee/test123"},
                )
        assert res.status_code == 200
        body = res.json()
        assert body["platform"] == "shopee_video"
        assert body["resolved_url"] == "https://sv.shopee.vn/share-video?post_id=88776655"
        assert body["download_url"] == "https://cvf.shopee.vn/file/clean_origin.mp4"
        assert body["is_watermark_free"] is True
        assert body["is_fallback"] is False
        assert body["source"] == "shopee_api_origin_video_url"

        # Case 2: No API stream & HTML only has og:video -> raise 422, do not spend points
        empty_api = MagicMock()
        empty_api.status_code = 403
        mock_http_fallback = AsyncMock()
        mock_http_fallback.get = AsyncMock(
            side_effect=[short_page, empty_api, empty_api, empty_api, empty_api]
        )
        mock_http_fallback.__aenter__ = AsyncMock(return_value=mock_http_fallback)
        mock_http_fallback.__aexit__ = AsyncMock(return_value=False)

        points_before = user.points_balance
        with patch("app.routers.video.httpx.AsyncClient", return_value=mock_http_fallback):
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
                fb = await ac.post(
                    "/api/video/extract",
                    json={"url": "https://vn.shp.ee/test123"},
                )
        assert fb.status_code == 422
        assert fb.json()["error"]["code"] == "VIDEO_EXTRACT_FAILED"
        assert user.points_balance == points_before
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_video_download_proxy_streams_with_cdn_headers() -> None:
    user = _make_user(points=500, is_vip=True)
    mock_db = AsyncMock()
    mock_db.scalar = AsyncMock(return_value=user)
    mock_db.add = MagicMock()
    mock_db.flush = AsyncMock()

    async def override_db() -> AsyncGenerator[AsyncMock, None]:
        yield mock_db

    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_current_user] = lambda: user

    captured_stream_headers: dict[str, str] = {}

    class _FakeStreamResp:
        status_code = 200
        headers = {"content-type": "video/mp4", "content-length": "8"}

        async def aiter_bytes(self, chunk_size: int = 65536):  # noqa: ARG002
            yield b"MP4BYTES"

        async def aclose(self) -> None:
            return None

    class _FakeStreamCtx:
        async def __aenter__(self) -> _FakeStreamResp:
            return _FakeStreamResp()

        async def __aexit__(self, *args: object) -> bool:
            return False

    fake_client = MagicMock()

    def _fake_stream(
        method: str,  # noqa: ARG001
        url: str,  # noqa: ARG001
        headers: dict[str, str] | None = None,
        **kwargs: object,  # noqa: ARG001
    ) -> _FakeStreamCtx:
        captured_stream_headers.update(headers or {})
        return _FakeStreamCtx()

    fake_client.stream = _fake_stream
    fake_client.aclose = AsyncMock()

    try:
        parsed_shopee = ParsedVideo(
            title="Shopee Review",
            thumbnail_url=None,
            video_url="https://cvf.shopee.vn/file/clean_proxy.mp4",
            source="shopee_api_origin_video_url",
            resolved_url="https://sv.shopee.vn/share-video?post_id=1",
        )
        with patch(
            "app.routers.video._parse_shopee_video_no_watermark",
            AsyncMock(
                return_value=(
                    parsed_shopee,
                    "https://sv.shopee.vn/share-video?post_id=1",
                    "Shopee Review",
                    None,
                )
            ),
        ):
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
                ext = await ac.post(
                    "/api/video/extract",
                    json={"url": "https://vn.shp.ee/abc"},
                )
                assert ext.status_code == 200
                dl_url = ext.json()["download_url"]
                assert dl_url == "https://cvf.shopee.vn/file/clean_proxy.mp4"

                with patch("app.routers.video.httpx.AsyncClient", return_value=fake_client):
                    dl = await ac.get("/api/video/download", params={"url": dl_url})
                    assert dl.status_code == 200
                    assert dl.content == b"MP4BYTES"
                    assert dl.headers["content-type"].startswith("video/mp4")
                    assert (
                        dl.headers["content-disposition"]
                        == 'attachment; filename="affiliate_video.mp4"'
                    )
                    assert captured_stream_headers.get("Referer") == "https://sv.shopee.vn/"
                    assert "iPhone" in captured_stream_headers.get("User-Agent", "")

                # Reject disallowed domains (SSRF prevention) and missing url
                blocked_domain = await ac.get(
                    "/api/video/download",
                    params={"url": "https://evil-attacker.com/steal.mp4"},
                )
                assert blocked_domain.status_code == 400
                assert blocked_domain.json()["error"]["code"] == "DISALLOWED_VIDEO_DOMAIN"

                blocked_internal = await ac.get(
                    "/api/video/download",
                    params={"url": "http://127.0.0.1:8000/internal.mp4"},
                )
                assert blocked_internal.status_code == 400

                missing = await ac.get("/api/video/download")
                assert missing.status_code == 400
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_shopee_next_data_strips_160000_and_wm_with_head_probe(
    caplog: pytest.LogCaptureFixture,
) -> None:
    user = _make_user(points=500, is_vip=True)
    mock_db = AsyncMock()
    mock_db.scalar = AsyncMock(return_value=user)
    mock_db.add = MagicMock()
    mock_db.flush = AsyncMock()

    async def override_db() -> AsyncGenerator[AsyncMock, None]:
        yield mock_db

    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_current_user] = lambda: user

    captured_get_headers: list[dict[str, str]] = []
    captured_head_urls: list[str] = []

    next_data_json = (
        '{"props":{"pageProps":{"item":{'
        '"watermarkVideoUrl":"https://down-zl-sg.vod.susercontent.com/mms/bad_watermarked.mp4",'
        '"videoUrl":"https://down-zl-sg.vod.susercontent.com/api/v4/11110103/mms/clip.1600005152.mp4"'
        "}}}}"
    )
    shopee_page = MagicMock()
    shopee_page.status_code = 200
    shopee_page.url = "https://sv.shopee.vn/share-video?post_id=112233"
    shopee_page.text = (
        '<html><head>'
        '<meta property="og:title" content="Review Shopee Sạch">'
        '<meta property="og:video" content="https://cvf.shopee.vn/file/og_bad_wm.mp4">'
        f'<script id="__NEXT_DATA__">{next_data_json}</script>'
        "</head><body></body></html>"
    )
    api_403 = MagicMock()
    api_403.status_code = 403

    head_200 = MagicMock()
    head_200.status_code = 200
    head_200.headers = {"content-type": "video/mp4"}

    async def _fake_get(
        url: str,  # noqa: ARG001
        headers: dict[str, str] | None = None,
        **kwargs: object,  # noqa: ARG001
    ) -> MagicMock:
        if headers:
            captured_get_headers.append(headers)
        if len(captured_get_headers) == 1:
            return shopee_page
        return api_403

    async def _fake_head(
        url: str,
        headers: dict[str, str] | None = None,  # noqa: ARG001
        **kwargs: object,  # noqa: ARG001
    ) -> MagicMock:
        captured_head_urls.append(url)
        return head_200

    mock_http = AsyncMock()
    mock_http.get = AsyncMock(side_effect=_fake_get)
    mock_http.head = AsyncMock(side_effect=_fake_head)
    mock_http.__aenter__ = AsyncMock(return_value=mock_http)
    mock_http.__aexit__ = AsyncMock(return_value=False)

    caplog.set_level("INFO")
    try:
        with patch("app.routers.video.httpx.AsyncClient", return_value=mock_http):
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
                res = await ac.post(
                    "/api/video/extract",
                    json={"url": "https://vn.shp.ee/short99"},
                )
        assert res.status_code == 200
        body = res.json()
        expected_clean = "https://down-zl-sg.vod.susercontent.com/api/v4/11110103/mms/clip.mp4"
        assert body["download_url"] == expected_clean
        assert body["is_watermark_free"] is True
        assert body["is_fallback"] is False
        assert captured_head_urls == [expected_clean]
        assert "iPhone" in captured_get_headers[0].get("User-Agent", "")
        assert any(
            "Shopee extracted "
            "raw_url=https://down-zl-sg.vod.susercontent.com/api/v4/11110103/mms/"
            "clip.1600005152.mp4 "
            f"clean_url={expected_clean}" in rec.message
            for rec in caplog.records
        )

        # Case 2: _wm.mp4 when HEAD fails (404) must remain is_watermark_free=False
        captured_get_headers.clear()
        captured_head_urls.clear()
        wm_page = MagicMock()
        wm_page.status_code = 200
        wm_page.url = "https://sv.shopee.vn/share-video?post_id=445566"
        wm_page.text = (
            '<script id="__NEXT_DATA__">{"playUrl":"https://cvf.shopee.vn/file/vid_wm.mp4"}'
            "</script>"
        )
        head_404 = MagicMock()
        head_404.status_code = 404
        head_404.headers = {}

        async def _fake_get_wm(
            url: str,  # noqa: ARG001
            headers: dict[str, str] | None = None,
            **kwargs: object,  # noqa: ARG001
        ) -> MagicMock:
            if headers:
                captured_get_headers.append(headers)
            return wm_page if len(captured_get_headers) == 1 else api_403

        mock_http_wm = AsyncMock()
        mock_http_wm.get = AsyncMock(side_effect=_fake_get_wm)
        mock_http_wm.head = AsyncMock(return_value=head_404)
        mock_http_wm.__aenter__ = AsyncMock(return_value=mock_http_wm)
        mock_http_wm.__aexit__ = AsyncMock(return_value=False)

        with patch("app.routers.video.httpx.AsyncClient", return_value=mock_http_wm):
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
                res2 = await ac.post(
                    "/api/video/extract",
                    json={"url": "https://vn.shp.ee/wm99"},
                )
        assert res2.status_code == 200
        body2 = res2.json()
        assert body2["is_watermark_free"] is False
        assert body2["is_fallback"] is True
        assert body2["download_url"] == "https://cvf.shopee.vn/file/vid_wm.mp4"
        assert body2["proxy_download_url"].startswith("/api/video/download?url=")
    finally:
        app.dependency_overrides.clear()
