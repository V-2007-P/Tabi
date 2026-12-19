"""Structured JSON logging, request correlation, worker liveness tracking, and readiness diagnostics."""

import asyncio
from contextvars import ContextVar
from dataclasses import dataclass
from datetime import datetime, timezone
import json
import logging
import os
import re
from typing import Any

import redis.asyncio as aioredis
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import TokenRedactionFilter, redact_sensitive_text
from app.db.models import EmailOutbox

request_id_ctx: ContextVar[str | None] = ContextVar("tabi_request_id", default=None)

_SAFE_REQ_ID_RE = re.compile(r"^[A-Za-z0-9_-]{4,64}$")


def sanitize_request_id(raw: str | None) -> str | None:
    if not raw:
        return None
    cleaned = raw.strip()
    return cleaned if _SAFE_REQ_ID_RE.match(cleaned) else None


class StructuredJsonFormatter(logging.Formatter):
    """Single-line JSON log formatter with request_id correlation and redaction."""

    def format(self, record: logging.LogRecord) -> str:
        ts = datetime.fromtimestamp(record.created, tz=timezone.utc).isoformat()
        payload: dict[str, Any] = {
            "timestamp": ts,
            "level": record.levelname,
            "logger": record.name,
            "message": redact_sensitive_text(record.getMessage()),
            "pid": os.getpid(),
        }
        req_id = request_id_ctx.get()
        if req_id:
            payload["request_id"] = req_id
        if record.exc_info and record.exc_info[0] is not None:
            payload["error_type"] = record.exc_info[0].__name__
        return redact_sensitive_text(json.dumps(payload, default=str))


def configure_logging() -> None:
    """Attach TokenRedactionFilter and structured JSON formatting in production."""
    redactor = TokenRedactionFilter()
    is_prod = (settings.environment or "").strip().lower() == "production"
    root = logging.getLogger()
    if is_prod:
        handler = logging.StreamHandler()
        handler.setFormatter(StructuredJsonFormatter())
        handler.addFilter(redactor)
        root.handlers = [handler]
        root.setLevel(logging.INFO)
    for logger_name in ("", "tabi", "uvicorn", "uvicorn.access", "uvicorn.error"):
        lg = logging.getLogger(logger_name)
        if not any(isinstance(f, TokenRedactionFilter) for f in lg.filters):
            lg.addFilter(redactor)


@dataclass
class WorkerState:
    name: str
    interval_seconds: int
    task: asyncio.Task[Any] | None = None
    started_at: datetime | None = None
    last_run_at: datetime | None = None
    last_success_at: datetime | None = None
    last_error_code: str | None = None
    consecutive_failures: int = 0
    stopped: bool = False


class WorkerRegistry:
    """Tracks in-process worker heartbeats and publishes cross-worker Redis heartbeats."""

    def __init__(self) -> None:
        self._workers: dict[str, WorkerState] = {}

    def register(self, name: str, interval_seconds: int, task: asyncio.Task[Any]) -> None:
        now = datetime.now(timezone.utc)
        self._workers[name] = WorkerState(
            name=name,
            interval_seconds=max(1, interval_seconds),
            task=task,
            started_at=now,
            stopped=False,
        )

    def mark_stopped(self, name: str) -> None:
        ws = self._workers.get(name)
        if ws is not None:
            ws.stopped = True

    def clear(self) -> None:
        self._workers.clear()

    async def record_success(self, name: str) -> None:
        now = datetime.now(timezone.utc)
        ws = self._workers.get(name)
        if ws is not None:
            ws.last_run_at = now
            ws.last_success_at = now
            ws.last_error_code = None
            ws.consecutive_failures = 0
            await self._publish_redis_heartbeat(name, ws.interval_seconds, now)

    def record_failure(self, name: str, error_code: str) -> None:
        now = datetime.now(timezone.utc)
        ws = self._workers.get(name)
        if ws is not None:
            ws.last_run_at = now
            ws.last_error_code = error_code[:64]
            ws.consecutive_failures += 1

    async def _publish_redis_heartbeat(
        self, name: str, interval_seconds: int, now: datetime
    ) -> None:
        url = (settings.redis_url or "").strip()
        if not url:
            return
        client: aioredis.Redis | None = None
        try:
            client = aioredis.from_url(url, decode_responses=True, socket_timeout=1.5)
            ttl = max(60, interval_seconds * 3)
            key = f"tabi:worker:{name}:heartbeat:{os.getpid()}"
            await client.set(key, now.isoformat(), ex=ttl)
        except Exception:
            pass
        finally:
            if client is not None:
                await client.aclose()

    def get_worker_snapshot(self, name: str) -> dict[str, Any]:
        ws = self._workers.get(name)
        if ws is None:
            return {"status": "not_started", "running": False}
        now = datetime.now(timezone.utc)
        task_running = ws.task is not None and not ws.task.done() and not ws.stopped
        stale_threshold = max(90, ws.interval_seconds * 3)

        status = "healthy"
        if not task_running:
            status = "unhealthy"
        elif ws.last_success_at is None:
            started_age = (
                (now - ws.started_at).total_seconds() if ws.started_at else 0.0
            )
            status = "starting" if started_age <= stale_threshold else "unhealthy"
        else:
            age = (now - ws.last_success_at).total_seconds()
            if age > stale_threshold:
                status = "unhealthy"
            elif ws.consecutive_failures >= 3:
                status = "degraded"

        return {
            "status": status,
            "running": task_running,
            "started_at": ws.started_at.isoformat() if ws.started_at else None,
            "last_run_at": ws.last_run_at.isoformat() if ws.last_run_at else None,
            "last_success_at": (
                ws.last_success_at.isoformat() if ws.last_success_at else None
            ),
            "last_error": ws.last_error_code,
            "consecutive_failures": ws.consecutive_failures,
        }

    def snapshot_all(self) -> dict[str, Any]:
        return {name: self.get_worker_snapshot(name) for name in self._workers}


worker_registry = WorkerRegistry()


async def check_redis_health() -> dict[str, Any]:
    """Verify Redis connectivity with short timeout; never exposes connection URLs."""
    url = (settings.redis_url or "").strip()
    if not url:
        return {"status": "unconfigured", "connected": False}
    client: aioredis.Redis | None = None
    try:
        client = aioredis.from_url(
            url, decode_responses=True, socket_connect_timeout=2.0, socket_timeout=2.0
        )
        pong = await client.ping()
        return {"status": "ok" if pong else "error", "connected": bool(pong)}
    except Exception as exc:
        return {
            "status": "error",
            "connected": False,
            "error_type": type(exc).__name__,
        }
    finally:
        if client is not None:
            await client.aclose()


async def get_outbox_metrics(db: AsyncSession) -> dict[str, Any]:
    """Return bounded aggregate email_outbox operational counts without any PII."""
    counts_rows = (
        await db.execute(
            select(EmailOutbox.status, func.count()).group_by(EmailOutbox.status)
        )
    ).all()
    by_status = {str(st): int(cnt) for st, cnt in counts_rows}

    oldest_pending = (
        await db.execute(
            select(func.min(EmailOutbox.created_at)).where(
                EmailOutbox.status.in_(("pending", "processing"))
            )
        )
    ).scalar_one_or_none()
    oldest_age_seconds: int | None = None
    if oldest_pending is not None:
        now = datetime.now(timezone.utc)
        ts = (
            oldest_pending
            if oldest_pending.tzinfo is not None
            else oldest_pending.replace(tzinfo=timezone.utc)
        )
        oldest_age_seconds = max(0, int((now - ts).total_seconds()))

    outbox_worker = worker_registry.get_worker_snapshot("email_outbox")
    return {
        "pending_count": by_status.get("pending", 0),
        "processing_count": by_status.get("processing", 0),
        "sent_count": by_status.get("sent", 0),
        "failed_count": by_status.get("failed", 0),
        "oldest_pending_age_seconds": oldest_age_seconds,
        "last_dispatcher_success_at": outbox_worker.get("last_success_at"),
        "last_dispatcher_error": outbox_worker.get("last_error"),
        "dossier_delivery_mode": "direct_smtp",
    }
