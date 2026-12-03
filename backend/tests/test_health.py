from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from httpx import AsyncClient

from app.main import _split_cors_origins


@pytest.mark.asyncio
async def test_health_check_ok(client: AsyncClient) -> None:
    mock_session = AsyncMock()
    mock_session.execute = AsyncMock(return_value=1)
    mock_session_cm = MagicMock()
    mock_session_cm.__aenter__ = AsyncMock(return_value=mock_session)
    mock_session_cm.__aexit__ = AsyncMock(return_value=False)

    mock_redis = AsyncMock()
    mock_redis.ping = AsyncMock(return_value=True)

    with (
        patch("app.main.AsyncSessionLocal", return_value=mock_session_cm),
        patch("app.main.get_redis", AsyncMock(return_value=mock_redis)),
    ):
        response = await client.get("/api/health")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["checks"] == {"database": "healthy", "redis": "healthy"}


def test_split_cors_origins_supports_domains_and_chrome_extension_wildcard() -> None:
    import re

    exact, regex = _split_cors_origins(
        [
            "https://aff.example.com/",
            "http://localhost:3000",
            "chrome-extension://*",
        ]
    )
    assert exact == ["https://aff.example.com", "http://localhost:3000"]
    assert regex is not None
    compiled = re.compile(regex)
    assert compiled.match("chrome-extension://abcdefghijklmnop")
    assert not compiled.match("https://evil.example.com")
