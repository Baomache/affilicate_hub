import json
from functools import lru_cache
from typing import Annotated

from pydantic import AliasChoices, Field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    """Centralized application settings loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
    )

    # Application
    APP_NAME: str = "AffiliateHub"
    APP_ENV: str = "development"
    DEBUG: bool = True
    API_V1_PREFIX: str = "/api/v1"
    SECRET_KEY: str = "change-this-application-secret-key-min-32-chars"

    # CORS & Frontend (supports both CORS_ORIGINS and BACKEND_CORS_ORIGINS)
    FRONTEND_URL: str = "http://localhost:5173"
    CORS_ORIGINS: Annotated[list[str], NoDecode] = Field(
        default=[
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "chrome-extension://*",
        ],
        validation_alias=AliasChoices("CORS_ORIGINS", "BACKEND_CORS_ORIGINS"),
    )

    # PostgreSQL
    DATABASE_URL: str = (
        "postgresql+asyncpg://postgres:postgres@postgres:5432/affiliate_hub"
    )
    DB_POOL_SIZE: int = 10
    DB_MAX_OVERFLOW: int = 20

    # Redis
    REDIS_URL: str = "redis://redis:6379/0"

    # JWT (falls back to SECRET_KEY when omitted)
    JWT_SECRET_KEY: str = ""
    JWT_REFRESH_SECRET_KEY: str = ""
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    # Google OAuth 2.0 (supports both GOOGLE_CLIENT_ID and GOOGLE_OAUTH_CLIENT_ID)
    GOOGLE_CLIENT_ID: str = Field(
        default="",
        validation_alias=AliasChoices("GOOGLE_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_ID"),
    )
    GOOGLE_OAUTH_CLIENT_SECRET: str = ""
    GOOGLE_OAUTH_REDIRECT_URI: str = "http://localhost:8000/api/v1/auth/google/callback"

    # VietQR & SePay (supports both VIETQR_BANK_BIN/NUMBER and VIETQR_BANK_ID/NO)
    VIETQR_BANK_BIN: str = Field(
        default="MB",
        validation_alias=AliasChoices("VIETQR_BANK_BIN", "VIETQR_BANK_ID"),
    )
    VIETQR_ACCOUNT_NUMBER: str = Field(
        default="",
        validation_alias=AliasChoices("VIETQR_ACCOUNT_NUMBER", "VIETQR_ACCOUNT_NO"),
    )
    VIETQR_ACCOUNT_NAME: str = ""
    VIETQR_TEMPLATE: str = "compact2"
    SEPAY_API_TOKEN: str = ""
    SEPAY_WEBHOOK_SECRET: str = ""

    # Shopee Affiliate Open API (supports both SHOPEE_AFFILIATE_* and SHOPEE_*)
    SHOPEE_AFFILIATE_APP_ID: str = Field(
        default="",
        validation_alias=AliasChoices("SHOPEE_AFFILIATE_APP_ID", "SHOPEE_APP_ID"),
    )
    SHOPEE_AFFILIATE_SECRET: str = Field(
        default="",
        validation_alias=AliasChoices("SHOPEE_AFFILIATE_SECRET", "SHOPEE_SECRET"),
    )
    SHOPEE_AFFILIATE_API_URL: str = "https://open-api.affiliate.shopee.vn/graphql"
    MOCK_SHOPEE_API: bool = False

    @field_validator("CORS_ORIGINS", mode="before")
    @classmethod
    def parse_cors_origins(cls, value: str | list[str]) -> list[str]:
        if isinstance(value, str):
            raw = value.strip()
            if not raw:
                return []
            if raw.startswith("["):
                parsed = json.loads(raw)
                return [str(origin).strip().rstrip("/") for origin in parsed]
            return [origin.strip().rstrip("/") for origin in raw.split(",") if origin.strip()]
        return [str(origin).strip().rstrip("/") for origin in value]

    @property
    def BACKEND_CORS_ORIGINS(self) -> list[str]:
        return self.CORS_ORIGINS

    @property
    def GOOGLE_OAUTH_CLIENT_ID(self) -> str:
        return self.GOOGLE_CLIENT_ID

    @model_validator(mode="after")
    def sync_jwt_secrets_from_secret_key(self) -> "Settings":
        if not self.JWT_SECRET_KEY:
            self.JWT_SECRET_KEY = self.SECRET_KEY
        if not self.JWT_REFRESH_SECRET_KEY:
            self.JWT_REFRESH_SECRET_KEY = f"{self.SECRET_KEY}_refresh"
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
