from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import validate_production_config
from app.core.observability import (
    check_redis_health,
    get_outbox_metrics,
    worker_registry,
)
from app.core.security import validate_recovery_key_config
from app.db.session import get_db

router = APIRouter(tags=["health"])

_REQUIRED_TABLES = ("stays", "users", "bookings", "email_outbox")


async def _collect_readiness(db: AsyncSession) -> tuple[bool, dict[str, object]]:
    db_ok = False
    has_pgvector = False
    stays_count = 0
    schema_ok = False
    outbox_metrics: dict[str, object] = {}

    try:
        await db.execute(text("SELECT 1"))
        db_ok = True
        vec_res = await db.execute(
            text("SELECT extname FROM pg_extension WHERE extname = 'vector'")
        )
        has_pgvector = vec_res.scalar_one_or_none() == "vector"

        tbl_res = await db.execute(
            text(
                "SELECT table_name FROM information_schema.tables "
                "WHERE table_schema = 'public' AND table_name = ANY(:names)"
            ),
            {"names": list(_REQUIRED_TABLES)},
        )
        found_tables = {str(r[0]) for r in tbl_res.all()}
        schema_ok = all(t in found_tables for t in _REQUIRED_TABLES)

        if "stays" in found_tables:
            count_res = await db.execute(text("SELECT COUNT(*) FROM stays"))
            stays_count = int(count_res.scalar_one() or 0)
        if "email_outbox" in found_tables:
            outbox_metrics = await get_outbox_metrics(db)
    except Exception as exc:
        db_ok = False
        outbox_metrics = {"error_type": type(exc).__name__}

    redis_status = await check_redis_health()
    redis_ok = bool(redis_status.get("connected"))

    config_ok = False
    try:
        validate_production_config()
        validate_recovery_key_config()
        config_ok = True
    except Exception:
        config_ok = False

    workers = worker_registry.snapshot_all()
    workers_ok = all(w.get("status") != "unhealthy" for w in workers.values())

    ready = db_ok and has_pgvector and schema_ok and redis_ok and config_ok and workers_ok
    payload: dict[str, object] = {
        "status": "ok" if ready else "degraded",
        "database": "connected" if db_ok else "unavailable",
        "pgvector": has_pgvector,
        "schema_ready": schema_ok,
        "stays_count": stays_count,
        "redis": redis_status,
        "config_ready": config_ok,
        "workers": workers,
        "email_outbox": outbox_metrics,
    }
    return ready, payload


@router.get("/health/live")
async def liveness_check() -> dict[str, str]:
    """Liveness probe: indicates the FastAPI process is running."""
    return {"status": "alive"}


@router.get("/health/ready")
async def readiness_check(db: AsyncSession = Depends(get_db)) -> JSONResponse:
    """Readiness probe: checks PostgreSQL, pgvector, schema, Redis, config, and workers."""
    ready, payload = await _collect_readiness(db)
    return JSONResponse(status_code=200 if ready else 503, content=payload)


@router.get("/health")
async def health_check(db: AsyncSession = Depends(get_db)) -> dict[str, object]:
    """Backward-compatible health endpoint with database, Redis, worker, and outbox summary."""
    ready, payload = await _collect_readiness(db)
    if payload.get("database") != "connected":
        raise HTTPException(
            status_code=503,
            detail="Database healthcheck failed.",
        )
    if not ready:
        payload["status"] = "degraded"
    return payload
