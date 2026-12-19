# TABI Local & Pre-Launch Operations Guide

## 1. Automated PostgreSQL Backups

- **Script:** `backend/scripts/backup_db.py`
- **Format:** `pg_dump -Fc` (restorable PostgreSQL custom archive) written atomically via `.tmp` rename.
- **Overlap Protection:** Exclusive non-blocking lock (`fcntl.flock`) on `$BACKUP_DIR/.backup.lock`.
- **Configuration (env vars):**
  - `BACKUP_DIR` (default: `/app/backups`)
  - `BACKUP_RETENTION_COUNT` (default: `7` newest dumps)
  - `BACKUP_RETENTION_DAYS` (default: `14` days)
- **Manual run (inside `tabi-backend`):**
  ```bash
  PYTHONPATH=/app python scripts/backup_db.py
  ```
- **Example daily cron (02:30 UTC):**
  ```cron
  30 2 * * * docker exec tabi-backend sh -c 'PYTHONPATH=/app python scripts/backup_db.py' >> /var/log/tabi_backup.log 2>&1
  ```

## 2. Backup Restoration Verification

- **Script:** `backend/scripts/verify_backup_restore.py`
- **Safety:** Restores into an isolated temporary database (`tabi_restore_verify_<timestamp>`), never touching the active database, and drops only the temporary database afterward while preserving the `.dump` file.
- **Verifies:** `pgvector` extension, required tables (`stays`, `room_types`, `users`, `bookings`, `itineraries`, `email_outbox`, `schema_migrations`), `stays >= 56`, embedded stays `>= 56`, and `room_types >= 56`.
- **Manual run:**
  ```bash
  PYTHONPATH=/app python scripts/verify_backup_restore.py
  ```

## 3. Operational Health & Failure Recovery

- **Script:** `backend/scripts/check_ops_health.py`
- **Checks:** `/health/live`, `/health/ready` (PostgreSQL, `pgvector`, Redis, `recovery_cleanup`, `email_outbox`, `auth_cleanup` worker health & `consecutive_failures`), `email_outbox.failed_count` (configurable via `OPS_MAX_FAILED_OUTBOX`), and latest `backup_status.jsonl` entry.
- **Manual run:**
  ```bash
  PYTHONPATH=/app python scripts/check_ops_health.py
  ```
- **Inspecting failures:**
  - Worker or DB/Redis degradation: inspect `curl -s http://localhost:8000/health/ready` and `docker logs tabi-backend --tail 100`.
  - Email outbox failures: query `SELECT id, email_type, status, attempts, last_error_code FROM email_outbox WHERE status = 'failed';` (never log or expose tokens/PII).
