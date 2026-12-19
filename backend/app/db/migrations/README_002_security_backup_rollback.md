# Migration 002 — Backup & Rollback Requirements

## Pre-Migration Backup
Before applying `002_security_capability_tokens.sql` in any environment:
1. Take a logical backup with `pg_dump -Fc -d tabi_db -f tabi_pre_002.dump` (or managed snapshot).
2. Verify the dump is readable with `pg_restore --list tabi_pre_002.dump`.

## Forward Migration (`002_security_capability_tokens.sql`)
- Adds nullable `access_token_hash`, `token_expires_at`, `token_revoked_at`, and `thread_id` columns to `bookings` (additive, non-destructive; legacy bookings remain untouched with `access_token_hash = NULL`).
- Creates `agent_threads` (`thread_id`, `owner_token_hash`, `client_request_id`, `client_request_expires_at`, `created_at`, `expires_at`).

## Rollback Procedure
If rollback is required:
1. Stop backend traffic or deploy the prior backend image.
2. Execute `002_security_capability_tokens.down.sql` (drops `agent_threads` and the new `bookings` columns/indexes) or restore `tabi_pre_002.dump`.
3. Note: any capability tokens issued after `002` will no longer be stored after rollback.
