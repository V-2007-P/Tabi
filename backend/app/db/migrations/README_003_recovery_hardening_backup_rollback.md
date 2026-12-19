# Migration 003 — Backup & Rollback Requirements

## Pre-Migration Backup
Before applying `003_stage2a_recovery_hardening.sql`:
1. Take a logical backup: `pg_dump -Fc -d tabi_db -f tabi_pre_003.dump`
2. Verify the dump: `pg_restore --list tabi_pre_003.dump`

## Forward Migration (`003_stage2a_recovery_hardening.sql`)
- Adds `idempotency_key_hash`, `recovery_secret_hash`, `recovery_token_enc`, and `recovery_expires_at` to `bookings` with unique index `uq_bookings_idempotency_key_hash` and cleanup index `idx_bookings_recovery_expires_at`.
- Adds `client_request_id_hash`, `recovery_secret_hash`, and `recovery_token_enc` to `agent_threads` with unique index `uq_agent_threads_client_request_id_hash` and cleanup index `idx_agent_threads_recovery_expires_at`.
- Additive and non-destructive; legacy rows remain untouched without new capabilities.

## Rollback Procedure
1. Stop backend traffic or deploy the prior backend image.
2. Execute `rollbacks/003_stage2a_recovery_hardening.down.sql` or restore `tabi_pre_003.dump`.
