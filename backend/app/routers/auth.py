import asyncio
import uuid
from datetime import datetime
from typing import Any

import jwt
from fastapi import APIRouter, Depends, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from google.auth.exceptions import GoogleAuthError
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.exceptions import AppError, ConflictError, ForbiddenError, UnauthorizedError
from app.core.security import create_access_token, decode_token, hash_password, verify_password
from app.models.user import User

router = APIRouter(prefix="/api/auth", tags=["Auth"])
bearer_scheme = HTTPBearer(auto_error=False)

DEFAULT_SIGNUP_POINTS = 10_000
VALID_GOOGLE_ISSUERS = ("accounts.google.com", "https://accounts.google.com")


# ---------------------------------------------------------------------------
# Pydantic Schemas
# ---------------------------------------------------------------------------


class RegisterRequest(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=120)
    password: str = Field(min_length=8, max_length=72)

    @field_validator("password")
    @classmethod
    def validate_bcrypt_byte_limit(cls, value: str) -> str:
        if len(value.encode("utf-8")) > 72:
            raise ValueError("Password must not exceed 72 UTF-8 bytes")
        return value


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=72)


class GoogleAuthRequest(BaseModel):
    credential: str | None = Field(default=None, min_length=1)
    id_token: str | None = Field(default=None, min_length=1)

    @model_validator(mode="after")
    def validate_token_present(self) -> "GoogleAuthRequest":
        if not self.credential and not self.id_token:
            raise ValueError("Missing Google credential token")
        return self

    @property
    def token(self) -> str:
        return self.credential or self.id_token or ""


class UserMeResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: EmailStr
    full_name: str
    points_balance: int
    vip_expires_at: datetime | None = None
    is_vip: bool
    created_at: datetime


class AuthTokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserMeResponse


# ---------------------------------------------------------------------------
# Dependencies
# ---------------------------------------------------------------------------


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> User:
    """Validate Bearer JWT access token and return the authenticated User."""
    if not credentials:
        raise UnauthorizedError("Missing authentication token")

    try:
        payload = decode_token(credentials.credentials)
        if payload.get("type") != "access":
            raise UnauthorizedError("Invalid token type")
        user_id = uuid.UUID(str(payload["sub"]))
    except (jwt.PyJWTError, KeyError, ValueError) as exc:
        raise UnauthorizedError("Invalid or expired authentication token") from exc

    user = await db.get(User, user_id)
    if user is None:
        raise UnauthorizedError("User account no longer exists")
    return user


async def require_vip(current_user: User = Depends(get_current_user)) -> User:
    """Ensure the authenticated user has an active VIP subscription."""
    if not current_user.is_vip:
        raise ForbiddenError("VIP subscription required to access this resource")
    return current_user


# ---------------------------------------------------------------------------
# Internal Helpers
# ---------------------------------------------------------------------------


def _build_token_response(user: User) -> AuthTokenResponse:
    access_token = create_access_token(
        subject=str(user.id),
        extra_claims={"email": user.email, "is_vip": user.is_vip},
    )
    return AuthTokenResponse(
        access_token=access_token,
        user=UserMeResponse.model_validate(user),
    )


async def _verify_google_id_token(raw_token: str) -> dict[str, Any]:
    if not settings.GOOGLE_CLIENT_ID:
        raise AppError(
            "Google OAuth client ID is not configured",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code="GOOGLE_OAUTH_UNCONFIGURED",
        )

    try:
        idinfo: dict[str, Any] = await asyncio.to_thread(
            google_id_token.verify_oauth2_token,
            raw_token,
            google_requests.Request(),
            settings.GOOGLE_CLIENT_ID,
        )
    except (ValueError, GoogleAuthError) as exc:
        raise UnauthorizedError("Invalid or expired Google ID token") from exc

    if idinfo.get("iss") not in VALID_GOOGLE_ISSUERS:
        raise UnauthorizedError("Invalid Google token issuer")
    if not idinfo.get("email_verified") or not idinfo.get("email"):
        raise UnauthorizedError("Google account email is missing or unverified")

    return idinfo


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------


@router.post(
    "/register",
    response_model=AuthTokenResponse,
    status_code=status.HTTP_201_CREATED,
)
async def register(
    payload: RegisterRequest,
    db: AsyncSession = Depends(get_db),
) -> AuthTokenResponse:
    """Register a new email/password account with 10,000 initial bonus points."""
    normalized_email = payload.email.lower().strip()
    existing = await db.scalar(select(User).where(User.email == normalized_email))
    if existing:
        raise ConflictError("Email is already registered")

    user = User(
        email=normalized_email,
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        points_balance=DEFAULT_SIGNUP_POINTS,
    )
    db.add(user)
    await db.flush()
    await db.refresh(user)
    return _build_token_response(user)


@router.post("/login", response_model=AuthTokenResponse)
async def login(
    payload: LoginRequest,
    db: AsyncSession = Depends(get_db),
) -> AuthTokenResponse:
    """Authenticate an account via email and bcrypt password."""
    normalized_email = payload.email.lower().strip()
    user = await db.scalar(select(User).where(User.email == normalized_email))

    if (
        not user
        or not user.password_hash
        or not verify_password(payload.password, user.password_hash)
    ):
        raise UnauthorizedError("Invalid email or password")

    return _build_token_response(user)


@router.post("/google", response_model=AuthTokenResponse)
async def google_login(
    payload: GoogleAuthRequest,
    db: AsyncSession = Depends(get_db),
) -> AuthTokenResponse:
    """Verify Google ID token and sign in or auto-provision user with 10,000 points."""
    idinfo = await _verify_google_id_token(payload.token)
    normalized_email = str(idinfo["email"]).lower().strip()

    user = await db.scalar(select(User).where(User.email == normalized_email))
    if user is None:
        display_name = str(idinfo.get("name") or normalized_email.split("@")[0]).strip()
        user = User(
            email=normalized_email,
            full_name=display_name[:120],
            password_hash=None,
            points_balance=DEFAULT_SIGNUP_POINTS,
        )
        db.add(user)
        await db.flush()
        await db.refresh(user)

    return _build_token_response(user)


@router.get("/me", response_model=UserMeResponse)
async def get_me(current_user: User = Depends(get_current_user)) -> UserMeResponse:
    """Return authenticated user profile, points balance, and active VIP status."""
    return UserMeResponse.model_validate(current_user)
