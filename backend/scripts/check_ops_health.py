"""Lightweight local operational monitoring script for TABI.

Checks /health/live, /health/ready, database/pgvector/Redis, background worker
consecutive failures, email_outbox.failed_count, and latest backup status.
Never prints secrets, tokens, or PII.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
import sys
from typing import Any
from urllib.error import URLError
from urllib.request import urlopen


def evaluate_readiness_payload(
    ready_payload: dict[str, Any],
    *,
    max_failed_outbox: int = 0,
    max_worker_failures: int = 0,
    backup_status: dict[str, Any] | None = None,
) -> tuple[bool, list[str]]:
    """Evaluate /health/ready JSON and backup status into (healthy, alerts)."""
    alerts: list[str] = []

    if ready_payload.get("status") != "ok":
        alerts.append(f"readiness status is {ready_payload.get('status')!r}")
    if ready_payload.get("database") != "connected":
        alerts.append("PostgreSQL database is unavailable")
    if not ready_payload.get("pgvector"):
        alerts.append("pgvector extension is missing")
    if not ready_payload.get("schema_ready"):
        alerts.append("database schema is incomplete")

    redis_info = ready_payload.get("redis") or {}
    if not redis_info.get("connected"):
        alerts.append("Redis is disconnected")

    workers = ready_payload.get("workers") or {}
    for w_name, w_state in workers.items():
        if w_state.get("status") != "healthy":
            alerts.append(f"worker '{w_name}' status={w_state.get('status')} last_error={w_state.get('last_error')}")
        if int(w_state.get("consecutive_failures") or 0) > max_worker_failures:
            alerts.append(
                f"worker '{w_name}' consecutive_failures={w_state.get('consecutive_failures')}"
            )

    outbox = ready_payload.get("email_outbox") or {}
    failed_cnt = int(outbox.get("failed_count") or 0)
    if failed_cnt > max_failed_outbox:
        alerts.append(f"email_outbox.failed_count={failed_cnt} exceeds threshold ({max_failed_outbox})")

    if backup_status is not None and backup_status.get("status") != "success":
        alerts.append(
            f"latest backup status={backup_status.get('status')} error={backup_status.get('error')}"
        )

    return len(alerts) == 0, alerts


def _fetch_json(url: str, timeout: float = 5.0) -> tuple[int, dict[str, Any]]:
    try:
        with urlopen(url, timeout=timeout) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except URLError as exc:
        return 0, {"error": str(exc.reason)}


def _read_latest_backup_status(backup_dir: Path) -> dict[str, Any] | None:
    status_file = backup_dir / "backup_status.jsonl"
    if not status_file.exists():
        return None
    lines = [ln.strip() for ln in status_file.read_text(encoding="utf-8").splitlines() if ln.strip()]
    if not lines:
        return None
    return json.loads(lines[-1])


def main() -> int:
    base_url = (os.environ.get("BACKEND_URL") or "http://localhost:8000").rstrip("/")
    backup_dir = Path(os.environ.get("BACKUP_DIR") or "/app/backups")
    max_failed_outbox = int(os.environ.get("OPS_MAX_FAILED_OUTBOX", "5"))
    max_worker_failures = int(os.environ.get("OPS_MAX_WORKER_FAILURES", "0"))

    live_status, live_body = _fetch_json(f"{base_url}/health/live")
    ready_status, ready_body = _fetch_json(f"{base_url}/health/ready")
    latest_backup = _read_latest_backup_status(backup_dir)

    if live_status != 200 or live_body.get("status") != "alive":
        print(json.dumps({"healthy": False, "alerts": [f"/health/live returned HTTP {live_status}"]}, indent=2))
        return 1

    healthy, alerts = evaluate_readiness_payload(
        ready_body,
        max_failed_outbox=max_failed_outbox,
        max_worker_failures=max_worker_failures,
        backup_status=latest_backup,
    )
    output = {
        "healthy": healthy,
        "ready_http_status": ready_status,
        "alerts": alerts,
        "stays_count": ready_body.get("stays_count"),
        "email_outbox": ready_body.get("email_outbox"),
        "latest_backup": latest_backup,
    }
    print(json.dumps(output, indent=2))
    return 0 if healthy else 1


if __name__ == "__main__":
    sys.exit(main())
