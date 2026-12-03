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
        with patch(
            "app.routers.video._parse_tiktok_no_watermark",
            AsyncMock(return_value=("Video Review Hot", "https://cdn.example/cover.jpg", "https://cdn.example/no-wm.mp4")),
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
