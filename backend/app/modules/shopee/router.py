from fastapi import APIRouter, Depends

from app.modules.auth.dependencies import get_current_user
from app.modules.shopee.schemas import ConvertLinkRequest, ConvertLinkResponse
from app.modules.shopee.service import ShopeeService
from app.modules.users.models import User

router = APIRouter(prefix="/shopee", tags=["Shopee Affiliate"])


@router.post("/short-link", response_model=ConvertLinkResponse)
async def convert_shopee_affiliate_link(
    payload: ConvertLinkRequest,
    _current_user: User = Depends(get_current_user),
) -> ConvertLinkResponse:
    """Convert a Shopee product URL into an affiliate tracking short link."""
    return await ShopeeService().generate_short_link(payload)
