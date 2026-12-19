"""Automated, lock-protected PostgreSQL backup script with retention pruning.

Never stores or logs database credentials. Uses pg_dump custom format (-Fc)
with atomic temp-file writes and fcntl file locking to prevent overlap.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import fcntl
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from typing import Any
from urllib.parse import urlparse

MIN_FREE_BYTES = 100 * 1024 * 1024  # 100 MB safety floor


def _parse_db_env(db_url: str | None = None) -> tuple[dict[str, str], str, str]:
    """Extract libpq env vars (without exposing password) and db name from SYNC_DATABASE_URL."""
    raw = (db_url or os.environ.get("SYNC_DATABASE_URL") or os.environ.get("DATABASE_URL") or "").strip()
    if not raw:
        raise RuntimeError("SYNC_DATABASE_URL or DATABASE_URL must be set.")
    normalized = raw.replace("postgresql+asyncpg://", "postgresql://")
    parsed = urlparse(normalized)
    if not parsed.hostname or not parsed.path or parsed.path == "/":
        raise RuntimeError("Invalid database URL format.")

    db_name = parsed.path.lstrip("/")
    pg_env = os.environ.copy()
    pg_env["PGHOST"] = parsed.hostname
    pg_env["PGPORT"] = str(parsed.port or 5432)
    if parsed.username:
        pg_env["PGUSER"] = parsed.username
    if parsed.password:
        pg_env["PGPASSWORD"] = parsed.password
    return pg_env, db_name, parsed.hostname


def _append_status(status_file: Path, record: dict[str, Any]) -> None:
    status_file.parent.mkdir(parents=True, exist_ok=True)
    with status_file.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(record, sort_keys=True) + "\n")


def prune_old_backups(
    backup_dir: Path,
    *,
    retention_count: int,
    retention_days: int,
) -> list[str]:
    """Prune .dump files exceeding retention_count or retention_days, keeping newest."""
    dumps = sorted(backup_dir.glob("tabi_*.dump"), key=lambda p: p.stat().st_mtime, reverse=True)
    cutoff = datetime.now(timezone.utc) - timedelta(days=max(1, retention_days))
    removed: list[str] = []

    for idx, path in enumerate(dumps):
        mtime = datetime.fromtimestamp(path.stat().st_mtime, tz=timezone.utc)
        over_count = idx >= max(1, retention_count)
        over_age = idx >= 1 and mtime < cutoff
        if over_count or over_age:
            path.unlink(missing_ok=True)
            removed.append(path.name)
    return removed


def run_backup(
    *,
    backup_dir: Path | None = None,
    retention_count: int | None = None,
    retention_days: int | None = None,
    db_url: str | None = None,
) -> dict[str, Any]:
    target_dir = Path(backup_dir or os.environ.get("BACKUP_DIR") or "/app/backups")
    target_dir.mkdir(parents=True, exist_ok=True)
    ret_count = int(retention_count if retention_count is not None else os.environ.get("BACKUP_RETENTION_COUNT", "7"))
    ret_days = int(retention_days if retention_days is not None else os.environ.get("BACKUP_RETENTION_DAYS", "14"))

    status_file = target_dir / "backup_status.jsonl"
    lock_path = target_dir / ".backup.lock"
    now = datetime.now(timezone.utc)
    ts_label = now.strftime("%Y%m%dT%H%M%SZ")

    lock_fh = lock_path.open("w", encoding="utf-8")
    try:
        try:
            fcntl.flock(lock_fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            rec = {
                "timestamp": now.isoformat(),
                "status": "skipped_overlap",
                "error": "Another backup job is already running.",
            }
            _append_status(status_file, rec)
            return rec

        usage = shutil.disk_usage(target_dir)
        if usage.free < MIN_FREE_BYTES:
            rec = {
                "timestamp": now.isoformat(),
                "status": "failed",
                "error": f"Insufficient disk space ({usage.free} bytes free < {MIN_FREE_BYTES}).",
            }
            _append_status(status_file, rec)
            return rec

        pg_env, db_name, _ = _parse_db_env(db_url)
        final_path = target_dir / f"tabi_{ts_label}.dump"
        tmp_path = target_dir / f".tabi_{ts_label}.dump.tmp"
        db_container = (os.environ.get("TABI_DB_CONTAINER") or "tabi-db").strip()

        try:
            if shutil.which("pg_dump"):
                proc = subprocess.run(
                    ["pg_dump", "-Fc", "-d", db_name, "-f", str(tmp_path)],
                    env=pg_env,
                    capture_output=True,
                    text=True,
                    timeout=300,
                    check=False,
                )
            elif shutil.which("docker"):
                with tmp_path.open("wb") as out_fh:
                    proc = subprocess.run(
                        [
                            "docker",
                            "exec",
                            "-e",
                            f"PGPASSWORD={pg_env.get('PGPASSWORD', '')}",
                            db_container,
                            "pg_dump",
                            "-Fc",
                            "-U",
                            pg_env.get("PGUSER", "tabi"),
                            "-d",
                            db_name,
                        ],
                        stdout=out_fh,
                        stderr=subprocess.PIPE,
                        text=False,
                        timeout=300,
                        check=False,
                    )
                proc_stderr = (proc.stderr or b"").decode("utf-8", errors="replace")
                proc = subprocess.CompletedProcess(proc.args, proc.returncode, stdout="", stderr=proc_stderr)
            else:
                raise FileNotFoundError("Neither 'pg_dump' nor 'docker' is available to run PostgreSQL backup.")
            if proc.returncode != 0 or not tmp_path.exists() or tmp_path.stat().st_size == 0:
                tmp_path.unlink(missing_ok=True)
                err_msg = (proc.stderr or "pg_dump failed").strip().splitlines()[-1] if proc.stderr else "pg_dump failed"
                rec = {
                    "timestamp": now.isoformat(),
                    "status": "failed",
                    "database": db_name,
                    "error": err_msg,
                }
                _append_status(status_file, rec)
                return rec

            tmp_path.replace(final_path)
            pruned = prune_old_backups(
                target_dir, retention_count=ret_count, retention_days=ret_days
            )
            rec = {
                "timestamp": now.isoformat(),
                "status": "success",
                "database": db_name,
                "file": str(final_path),
                "size_bytes": final_path.stat().st_size,
                "pruned_files": pruned,
            }
            _append_status(status_file, rec)
            return rec
        except Exception as exc:
            tmp_path.unlink(missing_ok=True)
            rec = {
                "timestamp": now.isoformat(),
                "status": "failed",
                "database": db_name,
                "error": f"{type(exc).__name__}: {exc}",
            }
            _append_status(status_file, rec)
            return rec
    finally:
        try:
            fcntl.flock(lock_fh.fileno(), fcntl.LOCK_UN)
        except Exception:
            pass
        lock_fh.close()


def main() -> int:
    result = run_backup()
    print(json.dumps(result, indent=2))
    return 0 if result.get("status") == "success" else 1


if __name__ == "__main__":
    sys.exit(main())
