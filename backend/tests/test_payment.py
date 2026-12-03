import uuid
from collections.abc import AsyncGenerator
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.database import get_db
from app.main import app
from app.models.transaction import Transaction, TransactionStatus
from app.models.user import User
from app.routers.auth import get_current_user


def _make_user(*, points: int = 10_000, vip_expires_at: datetime | None = None) -> User:
    return User(
        id=uuid.uuid4(),
        email="buyer@example.com",
        full_name="Buyer",
        password_hash=None,
        points_balance=points,
        vip_expires_at=vip_expires_at,
        created_at=datetime.now(UTC),
    )


@pytest.mark.asyncio
async def test_create_order_generates_vietqr_url() -> None:
    user = _make_user()
    mock_db = AsyncMock()
    mock_db.scalar = AsyncMock(return_value=None)
    mock_db.add = MagicMock()
    mock_db.flush = AsyncMock()

    async def fake_refresh(tx: Transaction) -> None:
        if tx.created_at is None:
            tx.created_at = datetime.now(UTC)

    mock_db.refresh = AsyncMock(side_effect=fake_refresh)

    async def override_db() -> AsyncGenerator[AsyncMock, None]:
        yield mock_db

    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_current_user] = lambda: user

    try:
        with (
            patch("app.routers.payment.settings.VIETQR_BANK_BIN", "970422"),
            patch("app.routers.payment.settings.VIETQR_ACCOUNT_NUMBER", "0123456789"),
            patch("app.routers.payment.settings.VIETQR_ACCOUNT_NAME", "AFFILIATE HUB"),
        ):
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
                resp = await ac.post("/api/payment/create-order", json={"package_type": "VIP_1M"})
    finally:
        app.dependency_overrides.clear()

    assert resp.status_code == 201
    data = resp.json()
    assert data["payment_code"].startswith("AFF")
    assert data["amount_vnd"] == 99_000
    assert data["status"] == "PENDING"
    assert "https://img.vietqr.io/image/970422-0123456789-compact2.png?" in data["qr_url"]
    assert "amount=99000" in data["qr_url"]
    assert f"addInfo={data['payment_code']}" in data["qr_url"]


@pytest.mark.asyncio
async def test_webhook_credits_vip_once_and_prevents_duplicates() -> None:
    user = _make_user(points=10_000, vip_expires_at=None)
    tx = Transaction(
        id=uuid.uuid4(),
        user_id=user.id,
        payment_code="AFF83921",
        amount_vnd=99_000,
        package_type="VIP_1M",
        status=TransactionStatus.PENDING,
        created_at=datetime.now(UTC),
    )

    mock_db = AsyncMock()
    mock_db.scalar = AsyncMock(side_effect=[tx, user, tx])

    async def override_db() -> AsyncGenerator[AsyncMock, None]:
        yield mock_db

    app.dependency_overrides[get_db] = override_db
    try:
        with patch("app.routers.payment.settings.SEPAY_WEBHOOK_SECRET", "super-secret"):
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
                first = await ac.post(
                    "/api/payment/webhook",
                    headers={"Authorization": "Apikey super-secret"},
                    json={
                        "id": 1,
                        "content": "MBVCB.123456.AFF83921.CT",
                        "transferType": "in",
                        "transferAmount": 99000,
                    },
                )
                second = await ac.post(
                    "/api/payment/webhook",
                    headers={"Authorization": "Apikey super-secret"},
                    json={
                        "id": 1,
                        "content": "MBVCB.123456.AFF83921.CT",
                        "transferType": "in",
                        "transferAmount": 99000,
                    },
                )
                bad_auth = await ac.post(
                    "/api/payment/webhook",
                    headers={"Authorization": "Apikey wrong-secret"},
                    json={"content": "AFF83921", "transferAmount": 99000},
                )
    finally:
        app.dependency_overrides.clear()

    assert first.status_code == 200
    assert first.json()["processed"] == 1
    assert tx.status == TransactionStatus.PAID
    assert user.vip_expires_at is not None
    assert user.vip_expires_at > datetime.now(UTC) + timedelta(days=29)

    assert second.status_code == 200
    assert second.json()["processed"] == 0
    assert second.json()["results"][0]["status"] == "already_paid"
    assert bad_auth.status_code == 401


@pytest.mark.asyncio
async def test_webhook_casso_points_and_status_endpoint() -> None:
    user = _make_user(points=10_000)
    tx = Transaction(
        id=uuid.uuid4(),
        user_id=user.id,
        payment_code="AFF55001",
        amount_vnd=50_000,
        package_type="POINTS_50K",
        status=TransactionStatus.PENDING,
        created_at=datetime.now(UTC),
    )

    mock_db = AsyncMock()
    mock_db.scalar = AsyncMock(side_effect=[tx, user, tx])

    async def override_db() -> AsyncGenerator[AsyncMock, None]:
        yield mock_db

    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_current_user] = lambda: user
    try:
        with patch("app.routers.payment.settings.SEPAY_WEBHOOK_SECRET", "casso-secret"):
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
                hook_resp = await ac.post(
                    "/api/payment/webhook",
                    headers={"Secure-Token": "casso-secret"},
                    json={
                        "error": 0,
                        "data": [
                            {"id": 99, "description": "NAP DIEM AFF55001", "amount": 50000}
                        ],
                    },
                )
                status_resp = await ac.get("/api/payment/status/AFF55001")
    finally:
        app.dependency_overrides.clear()

    assert hook_resp.status_code == 200
    assert hook_resp.json()["processed"] == 1
    assert user.points_balance == 60_000
    assert status_resp.status_code == 200
    assert status_resp.json()["status"] == "PAID"
