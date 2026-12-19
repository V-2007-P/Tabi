"""Safe PostgreSQL backup restoration verification into an isolated temporary DB.

Never overwrites or modifies the active TABI database. Preserves the original
backup file and drops only the temporary verification database afterward.
"""

from __future__ import annotations

from datetime import datetime, timezone
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from typing import Any

from scripts.backup_db import _parse_db_env

REQUIRED_TABLES = (
    "stays",
    "room_types",
    "users",
    "bookings",
    "itineraries",
    "email_outbox",
    "schema_migrations",
)


def _find_latest_backup(backup_dir: Path) -> Path:
    dumps = sorted(backup_dir.glob("tabi_*.dump"), key=lambda p: p.stat().st_mtime, reverse=True)
    if not dumps:
        raise FileNotFoundError(f"No tabi_*.dump backup files found in {backup_dir}")
    return dumps[0]


def verify_restore(
    backup_file: Path | None = None,
    *,
    backup_dir: Path | None = None,
    db_url: str | None = None,
) -> dict[str, Any]:
    target_dir = Path(backup_dir or os.environ.get("BACKUP_DIR") or "/app/backups")
    dump_path = Path(backup_file) if backup_file else _find_latest_backup(target_dir)
    if not dump_path.exists():
        raise FileNotFoundError(f"Backup file not found: {dump_path}")

    pg_env, active_db, _ = _parse_db_env(db_url)
    now = datetime.now(timezone.utc)
    temp_db = f"tabi_restore_verify_{now.strftime('%Y%m%d%H%M%S')}"
    if temp_db == active_db:
        raise RuntimeError("Refusing to restore into the active TABI database.")

    created_temp = False
    db_container = (os.environ.get("TABI_DB_CONTAINER") or "tabi-db").strip()
    use_docker = not shutil.which("psql") or not shutil.which("pg_restore")
    if use_docker and not shutil.which("docker"):
        raise FileNotFoundError("Neither 'psql'/'pg_restore' nor 'docker' is available.")

    def _run_psql(db: str, sql: str) -> subprocess.CompletedProcess[str]:
        if not use_docker:
            return subprocess.run(
                ["psql", "-d", db, "-t", "-A", "-F", "|", "-v", "ON_ERROR_STOP=1", "-c", sql],
                env=pg_env,
                capture_output=True,
                text=True,
                timeout=60,
                check=False,
            )
        return subprocess.run(
            [
                "docker",
                "exec",
                "-e",
                f"PGPASSWORD={pg_env.get('PGPASSWORD', '')}",
                db_container,
                "psql",
                "-U",
                pg_env.get("PGUSER", "tabi"),
                "-d",
                db,
                "-t",
                "-A",
                "-F",
                "|",
                "-v",
                "ON_ERROR_STOP=1",
                "-c",
                sql,
            ],
            capture_output=True,
            text=True,
            timeout=60,
            check=False,
        )

    try:
        create_res = _run_psql("postgres", f"CREATE DATABASE {temp_db};")
        if create_res.returncode != 0:
            raise RuntimeError(f"Failed to create temp DB {temp_db}: {create_res.stderr.strip()}")
        created_temp = True

        if not use_docker:
            restore_res = subprocess.run(
                ["pg_restore", "-d", temp_db, "--no-owner", "--no-acl", str(dump_path)],
                env=pg_env,
                capture_output=True,
                text=True,
                timeout=300,
                check=False,
            )
        else:
            with dump_path.open("rb") as in_fh:
                restore_res = subprocess.run(
                    [
                        "docker",
                        "exec",
                        "-i",
                        "-e",
                        f"PGPASSWORD={pg_env.get('PGPASSWORD', '')}",
                        db_container,
                        "pg_restore",
                        "-U",
                        pg_env.get("PGUSER", "tabi"),
                        "-d",
                        temp_db,
                        "--no-owner",
                        "--no-acl",
                    ],
                    stdin=in_fh,
                    capture_output=True,
                    timeout=300,
                    check=False,
                )
            restore_res = subprocess.CompletedProcess(
                restore_res.args,
                restore_res.returncode,
                stdout="",
                stderr=(restore_res.stderr or b"").decode("utf-8", errors="replace"),
            )
        if restore_res.returncode != 0:
            raise RuntimeError(f"pg_restore failed: {restore_res.stderr.strip()}")

        check_sql = (
            "SELECT "
            "(SELECT count(*) FROM pg_extension WHERE extname = 'vector'), "
            "(SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_name = ANY(ARRAY["
            + ",".join(f"'{t}'" for t in REQUIRED_TABLES)
            + "])), "
            "(SELECT count(*) FROM stays), "
            "(SELECT count(*) FROM stays WHERE embedding IS NOT NULL), "
            "(SELECT count(*) FROM room_types);"
        )
        q_res = _run_psql(temp_db, check_sql)
        if q_res.returncode != 0:
            raise RuntimeError(f"Verification query failed: {q_res.stderr.strip()}")

        parts = [int(x) for x in q_res.stdout.strip().split("|")]
        has_pgvector = parts[0] == 1
        tables_found = parts[1]
        stays_count = parts[2]
        embedded_stays = parts[3]
        rooms_count = parts[4]

        ok = (
            has_pgvector
            and tables_found == len(REQUIRED_TABLES)
            and stays_count >= 56
            and embedded_stays >= 56
            and rooms_count >= 56
        )
        return {
            "timestamp": now.isoformat(),
            "backup_file": str(dump_path),
            "temp_database": temp_db,
            "restore_status": "passed" if ok else "failed",
            "pgvector_enabled": has_pgvector,
            "required_tables_found": tables_found,
            "required_tables_expected": len(REQUIRED_TABLES),
            "stays_count": stays_count,
            "embedded_stays_count": embedded_stays,
            "room_types_count": rooms_count,
            "temp_database_cleaned": False,  # updated after finally block
        }
    finally:
        if created_temp:
            _run_psql("postgres", f"DROP DATABASE IF EXISTS {temp_db};")


def main() -> int:
    arg_file = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    result = verify_restore(arg_file)
    result["temp_database_cleaned"] = True
    print(json.dumps(result, indent=2))
    return 0 if result.get("restore_status") == "passed" else 1


if __name__ == "__main__":
    sys.exit(main())
