# TABI Operations, Backup, Restore & Deployment Runbook

## 1. PostgreSQL Logical Backup Procedure
Before any migration, major release, or scheduled maintenance:

1. Create a timestamped custom-format dump (never overwrite an existing backup):
   ```bash
   pg_dump -Fc -h <db-host> -U <postgres-user> -d <postgres-db> -f tabi_backup_$(date -u +%Y%m%dT%H%M%SZ).dump
   ```
2. Verify the dump is non-empty and structurally readable:
   ```bash
   pg_restore --list tabi_backup_<timestamp>.dump | head -n 30
   ```
3. Store backups in encrypted off-host storage with restricted IAM permissions.

## 2. Non-Destructive Restore Verification Procedure
Never run `pg_restore` against the active production database during routine verification.

1. Start an isolated temporary PostgreSQL container (`pgvector/pgvector:pg16`).
2. Create a scratch database (`tabi_restore_verify`) and enable `CREATE EXTENSION IF NOT EXISTS vector;`.
3. Restore the dump into the scratch database:
   ```bash
   pg_restore --no-owner --no-privileges -d tabi_restore_verify tabi_backup_<timestamp>.dump
   ```
4. Verify row counts (`stays`, `users`, `bookings`, `itineraries`, `schema_migrations`) and destroy the scratch container afterward.

## 3. Migration Pre-Deployment Checklist
1. Confirm a verified backup exists (Section 1).
2. Review additive/rollback SQL in `backend/app/db/migrations/` and `backend/app/db/migrations/rollbacks/`.
3. Apply migrations before starting new application workers:
   ```bash
   python -m scripts.migrate
   ```
4. Confirm applied versions in `schema_migrations`.

## 4. Rollback Considerations
- **Application rollback**: Redeploy the previous tagged backend image while keeping backward-compatible additive schema columns intact.
- **Schema rollback**: Only execute a `rollbacks/*.sql` script if the older application cannot tolerate the new schema, and only after stopping writers and taking a fresh backup. Dropping columns/tables discards data written after the forward migration.
- **Recovery key rotation**: Keep `TABI_RECOVERY_KEY_PREVIOUS` set during key rotation so in-flight 5-minute recovery tokens remain decryptable until they expire.

## 5. Post-Restart Operational Checks
After any container restart or deployment:
1. **Liveness**: `GET /health/live` returns `200 {"status": "alive"}`.
2. **Readiness**: `GET /health/ready` returns `200` with:
   - `database: "connected"`, `pgvector: true`, `schema_ready: true`
   - `redis.connected: true`
   - `config_ready: true`
   - `workers.recovery_cleanup.status`, `workers.email_outbox.status`, `workers.auth_cleanup.status` not `unhealthy`
3. **Email Outbox Visibility**: Check `email_outbox` counts in `/health/ready` (`failed_count`, `oldest_pending_age_seconds`, `last_dispatcher_error`). Note that `dossier_delivery_mode` is `direct_resend` (travel dossiers are sent directly via Resend rather than durably queued in `email_outbox`).
4. **Log Check**: Verify `X-Request-ID` is present in JSON logs and zero secrets/tokens appear.
