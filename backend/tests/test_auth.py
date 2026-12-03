import uuid
from collections.abc import AsyncGenerator
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import Depends, FastAPI
from httpx import ASGITransport, AsyncClient

from app.core.database import get_db
from app.core.exceptions import register_exception_handlers
from app.core.security import create_access_token, hash_password
from app.main import app
from app.models.user import User
from app.routers.auth import require_vip


def _make_user(
    *,
    email: str = "creator@example.com",
    full_name: str = "Creator",
    password: str | None = "SecretPass123",
    points_balance: int = 10000,
    vip_expires_at: datetime | None = None,
) -> User:
    return User(
        id=uuid.uuid4(),
        email=email,
        full_name=full_name,
        password_hash=hash_password(password) if password else None,
        points_balance=points_balance,
        vip_expires_at=vip_expires_at,
        created_at=datetime.now(UTC),
    )


@pytest.mark.asyncio
async def test_register_creates_user_with_10000_points() -> None:
    mock_db = AsyncMock()
    mock_db.scalar = AsyncMock(return_value=None)
    mock_db.add = MagicMock()
    mock_db.flush = AsyncMock()

    async def fake_refresh(obj: User) -> None:
        if obj.id is None:
            obj.id = uuid.uuid4()
        if obj.created_at is None:
            obj.created_at = datetime.now(UTC)

    mock_db.refresh = AsyncMock(side_effect=fake_refresh)

    async def override_get_db() -> AsyncGenerator[AsyncMock, None]:
        yield mock_db

    app.dependency_overrides[get_db] = override_get_db
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
            resp = await ac.post(
                "/api/auth/register",
                json={
                    "email": "NewUser@Example.com",
                    "full_name": "Nguyen Van A",
                    "password": "StrongPassword123",
                },
            )
    finally:
        app.dependency_overrides.clear()

    assert resp.status_code == 201
    data = resp.json()
    assert data["token_type"] == "bearer"
    assert data["access_token"]
    assert data["user"]["email"] == "newuser@example.com"
    assert data["user"]["points_balance"] == 10000
    assert data["user"]["is_vip"] is False


@pytest.mark.asyncio
async def test_login_verifies_bcrypt_password() -> None:
    user = _make_user(password="CorrectPass123")
    mock_db = AsyncMock()
    mock_db.scalar = AsyncMock(return_value=user)

    async def override_get_db() -> AsyncGenerator[AsyncMock, None]:
        yield mock_db

    app.dependency_overrides[get_db] = override_get_db
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
            ok_resp = await ac.post(
                "/api/auth/login",
                json={"email": user.email, "password": "CorrectPass123"},
            )
            bad_resp = await ac.post(
                "/api/auth/login",
                json={"email": user.email, "password": "WrongPassword"},
            )
    finally:
        app.dependency_overrides.clear()

    assert ok_resp.status_code == 200
    assert ok_resp.json()["access_token"]
    assert bad_resp.status_code == 401


@pytest.mark.asyncio
async def test_google_login_auto_creates_user_with_10000_points() -> None:
    mock_db = AsyncMock()
    mock_db.scalar = AsyncMock(return_value=None)
    mock_db.add = MagicMock()
    mock_db.flush = AsyncMock()

    async def fake_refresh(obj: User) -> None:
        if obj.id is None:
            obj.id = uuid.uuid4()
        if obj.created_at is None:
            obj.created_at = datetime.now(UTC)

    mock_db.refresh = AsyncMock(side_effect=fake_refresh)

    async def override_get_db() -> AsyncGenerator[AsyncMock, None]:
        yield mock_db

    app.dependency_overrides[get_db] = override_get_db
    google_claims = {
        "iss": "https://accounts.google.com",
        "email": "kol@gmail.com",
        "email_verified": True,
        "name": "KOL Creator",
    }

    try:
        with patch(
            "app.routers.auth._verify_google_id_token",
            AsyncMock(return_value=google_claims),
        ):
            async with AsyncClient(
                transport=ASGITransport(app=app),
                base_url="http://test",
            ) as ac:
                resp = await ac.post(
                    "/api/auth/google",
                    json={"credential": "mock-google-token"},
                )
    finally:
        app.dependency_overrides.clear()

    assert resp.status_code == 200
    body = resp.json()
    assert body["user"]["email"] == "kol@gmail.com"
    assert body["user"]["points_balance"] == 10000


@pytest.mark.asyncio
async def test_me_and_require_vip_dependency() -> None:
    non_vip_user = _make_user(vip_expires_at=datetime.now(UTC) - timedelta(days=1))
    vip_user = _make_user(
        email="vip@example.com",
        vip_expires_at=datetime.now(UTC) + timedelta(days=30),
    )

    mock_db = AsyncMock()

    async def override_get_db() -> AsyncGenerator[AsyncMock, None]:
        yield mock_db

    vip_app = FastAPI()
    register_exception_handlers(vip_app)

    @vip_app.get("/api/test-vip-only")
    async def _vip_only_probe(user: User = Depends(require_vip)) -> dict[str, str]:
        return {"email": user.email}

    app.dependency_overrides[get_db] = override_get_db
    vip_app.dependency_overrides[get_db] = override_get_db
    try:
        async with (
            AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac,
            AsyncClient(transport=ASGITransport(app=vip_app), base_url="http://test") as vip_ac,
        ):
            mock_db.get = AsyncMock(return_value=non_vip_user)
            non_vip_token = create_access_token(str(non_vip_user.id))

            me_resp = await ac.get(
                "/api/auth/me",
                headers={"Authorization": f"Bearer {non_vip_token}"},
            )
            denied_resp = await vip_ac.get(
                "/api/test-vip-only",
                headers={"Authorization": f"Bearer {non_vip_token}"},
            )

            mock_db.get = AsyncMock(return_value=vip_user)
            vip_token = create_access_token(str(vip_user.id))
            allowed_resp = await vip_ac.get(
                "/api/test-vip-only",
                headers={"Authorization": f"Bearer {vip_token}"},
            )
    finally:
        app.dependency_overrides.clear()
        vip_app.dependency_overrides.clear()

    assert me_resp.status_code == 200
    assert me_resp.json()["is_vip"] is False
    assert me_resp.json()["points_balance"] == 10000
    assert denied_resp.status_code == 403
    assert allowed_resp.status_code == 200
    assert allowed_resp.json() == {"email": "vip@example.com"}
