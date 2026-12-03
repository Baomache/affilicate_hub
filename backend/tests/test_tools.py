import uuid
from collections.abc import AsyncGenerator
from datetime import UTC, datetime
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.database import get_db
from app.core.redis import get_redis
from app.main import app
from app.models.short_link import ShortLink
from app.models.user import User
from app.routers.auth import get_current_user, require_vip
from app.routers.tools import extract_shopee_ids, strip_tracking_params


def _make_user(*, is_vip: bool = True) -> User:
    return User(
        id=uuid.uuid4(),
        email="creator@example.com",
        full_name="Creator",
        password_hash=None,
        points_balance=10_000,
        vip_expires_at=datetime(2099, 1, 1, tzinfo=UTC) if is_vip else None,
        created_at=datetime.now(UTC),
    )


def test_strip_tracking_params_and_extract_shopee_ids() -> None:
    clean_url, removed = strip_tracking_params(
        "https://shopee.vn/Ao-Thun-i.123456.987654321"
        "?sp_atk=abc&xptdk=xyz&utm_source=fb&af_siteid=1&uls_trackid=99&keep=ok"
    )
    assert clean_url == "https://shopee.vn/Ao-Thun-i.123456.987654321?keep=ok"
    assert set(removed) == {"sp_atk", "xptdk", "utm_source", "af_siteid", "uls_trackid"}

    assert extract_shopee_ids("https://shopee.vn/Ao-Thun-i.123456.987654321") == (
        123456,
        987654321,
    )
    assert extract_shopee_ids("https://shopee.vn/product/555/777888") == (555, 777888)


@pytest.mark.asyncio
async def test_clean_link_endpoint_follows_redirects() -> None:
    user = _make_user()
    app.dependency_overrides[get_current_user] = lambda: user

    try:
        with patch(
            "app.routers.tools.resolve_redirect_url",
            AsyncMock(
                return_value="https://shopee.vn/San-Pham-i.111.222?utm_medium=social&uls_trackid=12"
            ),
        ):
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
                resp = await ac.post(
                    "/api/tools/clean-link",
                    json={"url": "https://s.shopee.vn/abc123"},
                )
    finally:
        app.dependency_overrides.clear()

    assert resp.status_code == 200
    body = resp.json()
    assert body["clean_url"] == "https://shopee.vn/San-Pham-i.111.222"
    assert set(body["removed_params"]) == {"utm_medium", "uls_trackid"}


@pytest.mark.asyncio
async def test_create_short_link_and_redirect_from_redis() -> None:
    user = _make_user()
    mock_db = AsyncMock()
    mock_db.scalar = AsyncMock(return_value=None)
    mock_db.add = MagicMock()
    mock_db.flush = AsyncMock()

    async def fake_refresh(link: ShortLink) -> None:
        if link.id is None:
            link.id = uuid.uuid4()
        if link.created_at is None:
            link.created_at = datetime.now(UTC)
        if link.clicks_count is None:
            link.clicks_count = 0

    mock_db.refresh = AsyncMock(side_effect=fake_refresh)

    mock_redis = AsyncMock()
    mock_redis.set = AsyncMock(return_value=True)
    mock_redis.get = AsyncMock(return_value="https://shopee.vn/San-Pham-i.111.222")

    async def override_db() -> AsyncGenerator[AsyncMock, None]:
        yield mock_db

    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_redis] = lambda: mock_redis
    app.dependency_overrides[get_current_user] = lambda: user

    try:
        with patch("app.routers.tools._increment_short_link_clicks", AsyncMock()) as inc_mock:
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
                create_resp = await ac.post(
                    "/api/tools/short-link",
                    json={
                        "original_url": "https://shopee.vn/San-Pham-i.111.222",
                        "sub_id": "live_20h",
                    },
                )
                assert create_resp.status_code == 201
                created = create_resp.json()
                assert len(created["slug"]) == 6
                mock_redis.set.assert_awaited()

                redirect_resp = await ac.get(
                    f"/s/{created['slug']}",
                    follow_redirects=False,
                )
                assert redirect_resp.status_code == 302
                assert redirect_resp.headers["location"] == "https://shopee.vn/San-Pham-i.111.222"
                inc_mock.assert_awaited_once_with(created["slug"])
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_commission_lookup_parses_shopee_graphql() -> None:
    vip_user = _make_user(is_vip=True)
    app.dependency_overrides[require_vip] = lambda: vip_user

    mock_graphql_response = {
        "data": {
            "productOfferV2": {
                "nodes": [
                    {
                        "itemId": "987654321",
                        "shopId": "123456",
                        "productName": "Tai nghe Bluetooth Pro",
                        "price": "250000",
                        "commissionRate": "0.12",
                        "commission": "30000",
                        "shopName": "TechMall Official",
                        "imageUrl": "https://cf.shopee.vn/file/sample.jpg",
                        "productLink": "https://shopee.vn/product/123456/987654321",
                    }
                ]
            }
        }
    }

    try:
        with (
            patch("app.routers.tools.settings.MOCK_SHOPEE_API", False),
            patch("app.routers.tools.settings.SHOPEE_AFFILIATE_APP_ID", "1234567"),
            patch("app.routers.tools.settings.SHOPEE_AFFILIATE_SECRET", "secret-key"),
            patch(
                "app.routers.tools.ShopeeAffiliateClient.execute_graphql",
                AsyncMock(return_value=mock_graphql_response),
            ),
        ):
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
                resp = await ac.post(
                    "/api/tools/commission",
                    json={"url": "https://shopee.vn/Tai-nghe-i.123456.987654321"},
                )
    finally:
        app.dependency_overrides.clear()

    assert resp.status_code == 200
    body = resp.json()
    assert body["shop_id"] == 123456
    assert body["item_id"] == 987654321
    assert body["product_name"] == "Tai nghe Bluetooth Pro"
    assert body["price_vnd"] == 250000.0
    assert body["commission_rate_percent"] == 12.0
    assert body["estimated_commission_vnd"] == 30000.0


@pytest.mark.asyncio
async def test_commission_lookup_mock_mode() -> None:
    vip_user = _make_user(is_vip=True)
    app.dependency_overrides[require_vip] = lambda: vip_user

    try:
        with patch("app.routers.tools.settings.MOCK_SHOPEE_API", True):
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
                resp = await ac.post(
                    "/api/tools/commission",
                    json={"url": "https://shopee.vn/product/123456/987654321"},
                )
    finally:
        app.dependency_overrides.clear()

    assert resp.status_code == 200
    body = resp.json()
    assert body["shop_id"] == 123456
    assert body["item_id"] == 987654321
    assert "[MOCK]" in body["product_name"]
    assert body["commission_rate_percent"] == 9.5
