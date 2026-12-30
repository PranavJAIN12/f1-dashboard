import json
import logging
import os
import time
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.chat import ai_chat_enabled, router as chat_router
from app.api.routes import router
from app.openf1_service import cache_status

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO").upper(),
    format="%(message)s",
)
log = logging.getLogger("apex.http")


def _cors_origins() -> list[str]:
    raw = os.getenv("CORS_ORIGINS", "http://localhost:3000")
    return [origin.strip() for origin in raw.split(",") if origin.strip()]


@asynccontextmanager
async def lifespan(_app: FastAPI):
    log.info(json.dumps({
        "event": "startup",
        "service": "apex-data-engine",
        "version": _app.version,
        "ai_chat_enabled": ai_chat_enabled(),
        "cache": cache_status(),
    }))
    yield


app = FastAPI(
    title="APEX F1 Race Intelligence API",
    version="1.0.0",
    description="F1 races, drivers, teams, analytics, telemetry, live contracts and AI analyst APIs powered by OpenF1.",
    docs_url="/docs",
    redoc_url="/redoc",
    openapi_url="/openapi.json",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins(),
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Accept", "X-Request-ID"],
    expose_headers=["X-Request-ID"],
)


@app.middleware("http")
async def observability_and_security_headers(request: Request, call_next):
    request_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex
    request_id = request_id[:64]
    start = time.perf_counter()
    try:
        response = await call_next(request)
    except Exception:
        duration_ms = round((time.perf_counter() - start) * 1000, 2)
        log.exception(json.dumps({
            "event": "request_error",
            "request_id": request_id,
            "method": request.method,
            "path": request.url.path,
            "duration_ms": duration_ms,
        }))
        response = JSONResponse(
            status_code=500,
            content={"detail": {"code": "internal_error", "message": "Internal server error."}},
        )
    duration_ms = round((time.perf_counter() - start) * 1000, 2)
    response.headers["X-Request-ID"] = request_id
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    if request.url.path not in ("/health", "/ready"):
        log.info(json.dumps({
            "event": "request",
            "request_id": request_id,
            "method": request.method,
            "path": request.url.path,
            "status": response.status_code,
            "duration_ms": duration_ms,
        }))
    return response


app.include_router(router, prefix="/api/v1")
app.include_router(chat_router, prefix="/api/v1")


@app.get("/health", tags=["Health"], summary="Liveness probe")
def health():
    return {"status": "ok", "service": "apex-data-engine", "version": app.version}


@app.get("/ready", tags=["Health"], summary="Readiness probe")
def ready():
    return {
        "status": "ready",
        "service": "apex-data-engine",
        "version": app.version,
        "cache_mode": cache_status(),
        "ai_chat_enabled": ai_chat_enabled(),
    }
