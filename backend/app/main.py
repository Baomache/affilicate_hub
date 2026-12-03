import logging
import re
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import FastAPI, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, ORJSONResponse
from sqlalchemy import text

from app.api.v1.router import api_router
from app.core.config import settings
from app.core.database import AsyncSessionLocal, engine
from app.core.exceptions import register_exception_handlers
from app.core.logging import configure_logging
from app.core.redis import close_redis, get_redis, init_redis
from app.routers.auth import router as auth_router
from app.routers.live import router as live_router
from app.routers.payment import router as payment_router
from app.routers.tools import redirect_router as shortlink_redirect_router
from app.routers.tools import router as tools_router
from app.routers.video import router as video_router

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncGenerator[None, None]:
    """Manage startup and shutdown lifecycle for Redis and database pools."""
    configure_logging(debug=settings.DEBUG)
    logger.info("Starting %s in %s mode", settings.APP_NAME, settings.APP_ENV)

    try:
        redis_client = await init_redis()
        await redis_client.ping()
        logger.info("Redis connection established")
    except Exception as exc:
        logger.warning("Redis unavailable during startup: %s", exc)

    yield

    logger.info("Shutting down %s", settings.APP_NAME)
    await close_redis()
    await engine.dispose()


def _split_cors_origins(origins: list[str]) -> tuple[list[str], str | None]:
    """Split exact domain origins from wildcard patterns like chrome-extension://*."""
    exact_origins: list[str] = []
    regex_patterns: list[str] = []

    for origin in origins:
        cleaned = origin.strip().rstrip("/")
        if not cleaned:
            continue
        if "*" in cleaned and cleaned != "*":
            regex_patterns.append(re.escape(cleaned).replace(r"\*", ".*"))
        else:
            exact_origins.append(cleaned)

    combined_regex = f"^(?:{'|'.join(regex_patterns)})$" if regex_patterns else None
    return exact_origins, combined_regex


def create_application() -> FastAPI:
    """Application factory creating and configuring the FastAPI instance."""
    app = FastAPI(
        title=settings.APP_NAME,
        version="0.1.0",
        debug=settings.DEBUG,
        default_response_class=ORJSONResponse,
        docs_url="/api/docs" if settings.DEBUG else None,
        redoc_url="/api/redoc" if settings.DEBUG else None,
        openapi_url="/api/openapi.json" if settings.DEBUG else None,
        lifespan=lifespan,
    )

    # CORS Middleware (reads CORS_ORIGINS from .env; supports domains & chrome-extension://*)
    allow_origins, allow_origin_regex = _split_cors_origins(settings.CORS_ORIGINS)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allow_origins,
        allow_origin_regex=allow_origin_regex,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # Domain exception handlers & routers
    register_exception_handlers(app)
    app.include_router(auth_router)
    app.include_router(payment_router)
    app.include_router(tools_router)
    app.include_router(live_router)
    app.include_router(video_router)
    app.include_router(shortlink_redirect_router)
    app.include_router(api_router, prefix=settings.API_V1_PREFIX)

    @app.get("/api/health", tags=["Health"])
    async def health_check() -> JSONResponse:
        """Verify PostgreSQL and Redis connectivity for Docker/LB health probes."""
        checks: dict[str, str] = {"database": "unhealthy", "redis": "unhealthy"}

        try:
            async with AsyncSessionLocal() as session:
                await session.execute(text("SELECT 1"))
            checks["database"] = "healthy"
        except Exception as exc:
            logger.error("Database health check failed: %s", exc)

        try:
            redis_client = await get_redis()
            if await redis_client.ping():
                checks["redis"] = "healthy"
        except Exception as exc:
            logger.error("Redis health check failed: %s", exc)

        is_healthy = all(state == "healthy" for state in checks.values())
        http_status = status.HTTP_200_OK if is_healthy else status.HTTP_503_SERVICE_UNAVAILABLE

        return JSONResponse(
            status_code=http_status,
            content={
                "status": "ok" if is_healthy else "degraded",
                "service": settings.APP_NAME,
                "environment": settings.APP_ENV,
                "checks": checks,
            },
        )

    return app


app = create_application()
