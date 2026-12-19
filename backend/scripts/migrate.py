"""Repeatable versioned database migration runner (python -m scripts.migrate)."""

from pathlib import Path
import sys

import psycopg

from app.core.config import settings

MIGRATIONS_DIR = Path(__file__).resolve().parent.parent / "app" / "db" / "migrations"


def _get_sync_dsn() -> str:
    dsn = settings.sync_database_url or settings.database_url
    return dsn.replace("postgresql+asyncpg://", "postgresql://")


def run_migrations() -> dict[str, list[str]]:
    dsn = _get_sync_dsn()
    migration_files = sorted(
        p for p in MIGRATIONS_DIR.glob("*.sql") if not p.name.startswith("._")
    )
    applied_now: list[str] = []
    skipped: list[str] = []

    with psycopg.connect(dsn, autocommit=False) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS schema_migrations (
                    version TEXT PRIMARY KEY,
                    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                """
            )
            conn.commit()

            cur.execute("SELECT version FROM schema_migrations;")
            existing_versions = {row[0] for row in cur.fetchall()}

            for sql_path in migration_files:
                version = sql_path.stem
                if version in existing_versions:
                    skipped.append(version)
                    continue

                sql_text = sql_path.read_text(encoding="utf-8")
                cur.execute(sql_text)
                cur.execute(
                    "INSERT INTO schema_migrations (version) VALUES (%s) ON CONFLICT (version) DO NOTHING;",
                    (version,),
                )
                conn.commit()
                applied_now.append(version)

    return {"applied": applied_now, "skipped": skipped}


if __name__ == "__main__":
    result = run_migrations()
    print(f"Migrations applied: {result['applied']}, already applied (skipped): {result['skipped']}")
    sys.exit(0)
