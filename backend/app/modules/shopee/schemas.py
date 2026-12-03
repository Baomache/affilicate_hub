from pydantic import BaseModel, HttpUrl


class ProductOfferQuery(BaseModel):
    keyword: str
    page: int = 1
    limit: int = 20


class ConvertLinkRequest(BaseModel):
    origin_url: HttpUrl
    sub_ids: list[str] = []


class ConvertLinkResponse(BaseModel):
    origin_url: str
    short_link: str
    sub_ids: list[str]
