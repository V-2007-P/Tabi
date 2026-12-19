import asyncio
from contextlib import asynccontextmanager
import logging
import time
import uuid

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from app.agent.checkpointer import close_agent_runtime, init_agent_runtime
from app.api.routes import account, admin, agent, auth, bookings, health, stays, voice
from app.core.config import settings, validate_production_config
from app.core.observability import (
    configure_logging,
    request_id_ctx,
    sanitize_request_id,
    worker_registry,
)
from app.core.security import (
    cleanup_expired_auth_records,
    cleanup_expired_recovery_tokens,
    validate_recovery_key_config,
)
from app.db.session import AsyncSessionLocal
from app.services.email_service import dispatch_due_outbox_events
from app.services.llm_guard import close_llm_guard

logger = logging.getLogger("tabi.lifecycle")
http_logger = logging.getLogger("tabi.http")


async def _recovery_cleanup_loop(interval_seconds: int | None = None) -> None:
    """Periodically sweep expired recovery ciphertext; runs immediately at startup."""
    interval = max(
        1,
        interval_seconds
        if interval_seconds is not None
        else settings.recovery_cleanup_interval_seconds,
    )
    while True:
        try:
            async with AsyncSessionLocal() as db:
                counts = await cleanup_expired_recovery_tokens(db)
            await worker_registry.record_success("recovery_cleanup")
            if counts["bookings_cleared"] > 0 or counts["threads_cleared"] > 0:
                logger.info(
                    "Recovery token cleanup cleared bookings=%d threads=%d",
                    counts["bookings_cleared"],
                    counts["threads_cleared"],
                )
        except asyncio.CancelledError:
            worker_registry.mark_stopped("recovery_cleanup")
            break
        except Exception as exc:
            worker_registry.record_failure("recovery_cleanup", type(exc).__name__)
            logger.warning(
                "Recovery token cleanup failed (err_type=%s)", type(exc).__name__
            )

        try:
            await asyncio.sleep(interval)
        except asyncio.CancelledError:
            worker_registry.mark_stopped("recovery_cleanup")
            break


async def _outbox_dispatch_loop(interval_seconds: int | None = None) -> None:
    """Periodically dispatch due/stale email outbox events outside signup transactions."""
    interval = max(
        1,
        interval_seconds
        if interval_seconds is not None
        else settings.auth_outbox_poll_interval_seconds,
    )
    while True:
        try:
            counts = await dispatch_due_outbox_events(limit=20)
            await worker_registry.record_success("email_outbox")
            if counts.get("sent", 0) > 0 or counts.get("failed", 0) > 0:
                logger.info(
                    "Email outbox poll sent=%d pending=%d failed=%d",
                    counts.get("sent", 0),
                    counts.get("pending", 0),
                    counts.get("failed", 0),
                )
        except asyncio.CancelledError:
            worker_registry.mark_stopped("email_outbox")
            break
        except Exception as exc:
            worker_registry.record_failure("email_outbox", type(exc).__name__)
            logger.warning(
                "Email outbox dispatch failed (err_type=%s)", type(exc).__name__
            )

        try:
            await asyncio.sleep(interval)
        except asyncio.CancelledError:
            worker_registry.mark_stopped("email_outbox")
            break


async def _auth_record_cleanup_loop(interval_seconds: int | None = None) -> None:
    """Periodically delete expired auth sessions and verification/reset tokens in bounded batches."""
    interval = max(
        1,
        interval_seconds
        if interval_seconds is not None
        else settings.auth_cleanup_interval_seconds,
    )
    while True:
        try:
            async with AsyncSessionLocal() as db:
                counts = await cleanup_expired_auth_records(db)
            await worker_registry.record_success("auth_cleanup")
            if any(counts.values()):
                logger.info(
                    "Expired auth cleanup deleted sessions=%d verifications=%d resets=%d",
                    counts["sessions_deleted"],
                    counts["verification_tokens_deleted"],
                    counts["password_reset_tokens_deleted"],
                )
        except asyncio.CancelledError:
            worker_registry.mark_stopped("auth_cleanup")
            break
        except Exception as exc:
            worker_registry.record_failure("auth_cleanup", type(exc).__name__)
            logger.warning(
                "Expired auth cleanup failed (err_type=%s)", type(exc).__name__
            )

        try:
            await asyncio.sleep(interval)
        except asyncio.CancelledError:
            worker_registry.mark_stopped("auth_cleanup")
            break


@asynccontextmanager
async def lifespan(_app: FastAPI):
    configure_logging()
    validate_production_config()
    validate_recovery_key_config()
    await init_agent_runtime()
    worker_registry.clear()
    cleanup_task = asyncio.create_task(
        _recovery_cleanup_loop(),
        name="tabi-recovery-cleanup",
    )
    outbox_task = asyncio.create_task(
        _outbox_dispatch_loop(),
        name="tabi-email-outbox-dispatcher",
    )
    auth_cleanup_task = asyncio.create_task(
        _auth_record_cleanup_loop(),
        name="tabi-auth-record-cleanup",
    )
    worker_registry.register(
        "recovery_cleanup", settings.recovery_cleanup_interval_seconds, cleanup_task
    )
    worker_registry.register(
        "email_outbox", settings.auth_outbox_poll_interval_seconds, outbox_task
    )
    worker_registry.register(
        "auth_cleanup", settings.auth_cleanup_interval_seconds, auth_cleanup_task
    )
    try:
        yield
    finally:
        for name in ("recovery_cleanup", "email_outbox", "auth_cleanup"):
            worker_registry.mark_stopped(name)
        cleanup_task.cancel()
        outbox_task.cancel()
        auth_cleanup_task.cancel()
        await asyncio.gather(
            cleanup_task, outbox_task, auth_cleanup_task, return_exceptions=True
        )
        await close_llm_guard()
        await close_agent_runtime()


app = FastAPI(
    title="Tabi AI Travel Backend",
    version="0.3.0",
    description="FastAPI + PostgreSQL (pgvector) + LangGraph backend for Tabi.",
    lifespan=lifespan,
)


@app.middleware("http")
async def request_correlation_middleware(request: Request, call_next):
    incoming_id = sanitize_request_id(request.headers.get("X-Request-ID"))
    req_id = incoming_id or uuid.uuid4().hex[:16]
    token = request_id_ctx.set(req_id)
    started = time.perf_counter()
    try:
        response = await call_next(request)
        duration_ms = round((time.perf_counter() - started) * 1000, 1)
        response.headers["X-Request-ID"] = req_id
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        if request.url.path.startswith(("/api/auth/", "/api/account/")):
            response.headers.setdefault("Cache-Control", "no-store")
        http_logger.info(
            "http_request method=%s path=%s status=%d duration_ms=%.1f",
            request.method,
            request.url.path,
            response.status_code,
            duration_ms,
        )
        return response
    except Exception as exc:
        duration_ms = round((time.perf_counter() - started) * 1000, 1)
        http_logger.warning(
            "http_request_error method=%s path=%s err_type=%s duration_ms=%.1f",
            request.method,
            request.url.path,
            type(exc).__name__,
            duration_ms,
        )
        raise
    finally:
        request_id_ctx.reset(token)


def _resolve_allowed_origins() -> list[str]:
    raw_list = (settings.frontend_allowed_origins or "").strip()
    candidates = (
        [o.strip().rstrip("/") for o in raw_list.split(",") if o.strip()]
        if raw_list
        else [settings.frontend_origin.strip().rstrip("/")]
    )
    return [o for o in candidates if o and o != "*"]


app.add_middleware(
    CORSMiddleware,
    allow_origins=_resolve_allowed_origins(),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=[
        "Content-Type",
        "Authorization",
        "X-Request-ID",
        "X-Tabi-Booking-Token",
        "X-Tabi-Thread-Token",
        "X-Tabi-Recovery-Secret",
    ],
    expose_headers=["X-Request-ID"],
    max_age=600,
)

app.include_router(health.router)
app.include_router(auth.router, prefix="/api")
app.include_router(account.router, prefix="/api")
app.include_router(admin.router, prefix="/api")
app.include_router(stays.router, prefix="/api")
app.include_router(bookings.router, prefix="/api")
app.include_router(agent.router, prefix="/api")
app.include_router(voice.router, prefix="/api")
