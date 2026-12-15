"""SaringRiset AI — FastAPI application entrypoint."""
from __future__ import annotations

import logging
import secrets
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from . import database
from .config import settings
from .inference import get_engine
from .routers import admin, analyze, auth, credits

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
logger = logging.getLogger("saringriset")

APP_STARTED_AT = time.time()


@asynccontextmanager
async def lifespan(_: FastAPI):
    database.init_db()
    purged = database.purge_expired_jobs()
    if purged:
        logger.info("TTL purge removed %s expired job(s)", purged)
    for warning in settings.warnings():
        logger.warning("CONFIG: %s", warning)
    logger.info(
        "SaringRiset AI %s started (env=%s, db=%s, inference=%s)",
        settings.version,
        settings.app_env,
        settings.database_path,
        get_engine().active_tier,
    )
    yield
    logger.info("SaringRiset AI stopped")


app = FastAPI(
    title="SaringRiset AI API",
    description=(
        "Zero-hallucination, extractive literature-matrix API for Indonesian "
        "students and researchers. Every matrix cell is a verbatim sentence with "
        "a page anchor and confidence score."
    ),
    version=settings.version,
    docs_url="/api/docs" if settings.enable_api_docs else None,
    redoc_url="/api/redoc" if settings.enable_api_docs else None,
    openapi_url="/api/openapi.json" if settings.enable_api_docs else None,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.cors_origins),
    allow_origin_regex=settings.cors_origin_regex or None,
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=[
        "Content-Type",
        "Authorization",
        "X-Session-ID",
        "X-Admin-Token",
        "X-Admin-Password",
        "X-Consent-Version",
    ],
    expose_headers=["Content-Disposition", "X-Request-ID"],
    max_age=600,
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    started = time.perf_counter()
    request_id = secrets.token_hex(8)
    if request.url.path == "/api/analyze":
        content_length = request.headers.get("content-length")
        if content_length:
            try:
                too_large = int(content_length) > (
                    settings.max_pdf_bytes * settings.max_batch_files + 5 * 1024 * 1024
                )
            except ValueError:
                too_large = False
            if too_large:
                return JSONResponse(
                    status_code=413,
                    content={
                        "detail": {
                            "code": "BATCH_TOO_LARGE",
                            "message": "Total ukuran batch melebihi batas server.",
                        }
                    },
                )
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    response.headers.setdefault("X-Request-ID", request_id)
    if settings.is_production or request.headers.get("x-forwarded-proto", "").lower() == "https":
        response.headers.setdefault(
            "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
        )
    if request.url.path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "no-store")
        if request.url.path not in {"/api/docs", "/api/redoc"}:
            response.headers.setdefault(
                "Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'"
            )
        response.headers["X-Process-Time-Ms"] = f"{(time.perf_counter() - started) * 1000:.1f}"
    return response


app.include_router(analyze.router)
app.include_router(auth.router)
app.include_router(credits.router)
app.include_router(admin.router)


@app.get("/api/health", tags=["system"])
def health() -> dict:
    engine = get_engine()
    db_ok = database.healthcheck()
    return {
        "status": "ok" if db_ok else "degraded",
        "app": settings.app_name,
        "version": settings.version,
        "database": "ok" if db_ok else "error",
        "inference": {
            "active_tier": engine.active_tier,
            "tiers": [tier.name for tier in engine.tiers],
        },
        "uptime_seconds": round(time.time() - APP_STARTED_AT, 1),
        "timestamp": database.utcnow(),
    }


@app.get("/api/config", tags=["system"])
def public_config() -> dict:
    return settings.public_config()


@app.get("/api", tags=["system"])
@app.get("/", include_in_schema=False)
def root() -> dict:
    payload = {
        "name": settings.app_name,
        "version": settings.version,
        "health": "/api/health",
        "message": "API zero-hallucination untuk matriks literatur ekstraktif.",
    }
    if settings.enable_api_docs:
        payload["docs"] = "/api/docs"
    return payload


_static_dir = Path(__file__).resolve().parent / "static"
if _static_dir.exists():
    app.mount("/static", StaticFiles(directory=str(_static_dir)), name="static")


@app.exception_handler(404)
async def not_found_handler(request: Request, exc):  # noqa: ANN001
    if request.url.path.startswith("/api/"):
        return JSONResponse(
            status_code=404,
            content={
                "detail": {
                    "code": "NOT_FOUND",
                    "message": "Endpoint tidak ditemukan.",
                }
            },
        )
    return JSONResponse(status_code=404, content={"detail": "Not found"})
