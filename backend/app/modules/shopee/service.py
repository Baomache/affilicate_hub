from app.core.exceptions import AppError
from app.modules.shopee.client import ShopeeAffiliateClient
from app.modules.shopee.schemas import ConvertLinkRequest, ConvertLinkResponse


class ShopeeService:
    def __init__(self, client: ShopeeAffiliateClient | None = None) -> None:
        self._client = client or ShopeeAffiliateClient()

    async def generate_short_link(self, payload: ConvertLinkRequest) -> ConvertLinkResponse:
        query = """
        mutation GenerateShortLink($input: ShortLinkInput!) {
          generateShortLink(input: $input) {
            shortLink
          }
        }
        """
        variables = {
            "input": {
                "originUrl": str(payload.origin_url),
                "subIds": payload.sub_ids[:5],
            }
        }
        result = await self._client.execute_graphql(query, variables)
        errors = result.get("errors")
        if errors:
            raise AppError(f"Shopee API error: {errors[0].get('message', 'Unknown error')}")
        short_link = result.get("data", {}).get("generateShortLink", {}).get("shortLink", "")
        return ConvertLinkResponse(
            origin_url=str(payload.origin_url),
            short_link=short_link,
            sub_ids=payload.sub_ids[:5],
        )
