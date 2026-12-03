import hashlib
import json
import time
from typing import Any

import httpx

from app.core.config import settings


class ShopeeAffiliateClient:
    """Async GraphQL client for Shopee Affiliate Open API."""

    def __init__(
        self,
        app_id: str | None = None,
        secret: str | None = None,
        api_url: str | None = None,
    ) -> None:
        self._app_id = app_id or settings.SHOPEE_AFFILIATE_APP_ID
        self._secret = secret or settings.SHOPEE_AFFILIATE_SECRET
        self._api_url = api_url or settings.SHOPEE_AFFILIATE_API_URL

    def _build_auth_header(self, payload_str: str) -> str:
        timestamp = int(time.time())
        raw_signature = f"{self._app_id}{timestamp}{payload_str}{self._secret}"
        signature = hashlib.sha256(raw_signature.encode("utf-8")).hexdigest()
        return (
            f"SHA256 Credential={self._app_id}, Timestamp={timestamp}, Signature={signature}"
        )

    async def execute_graphql(
        self,
        query: str,
        variables: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        body = {"query": query, "variables": variables or {}}
        payload_str = json.dumps(body, separators=(",", ":"))
        headers = {
            "Authorization": self._build_auth_header(payload_str),
            "Content-Type": "application/json",
        }
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.post(self._api_url, content=payload_str, headers=headers)
            response.raise_for_status()
            return response.json()
