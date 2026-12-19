-- Rollback for Stage 2A Migration 002
DROP INDEX IF EXISTS idx_agent_threads_expires_at;
DROP TABLE IF EXISTS agent_threads;
DROP INDEX IF EXISTS idx_bookings_thread_id;
ALTER TABLE bookings
    DROP COLUMN IF EXISTS thread_id,
    DROP COLUMN IF EXISTS token_revoked_at,
    DROP COLUMN IF EXISTS token_expires_at,
    DROP COLUMN IF EXISTS access_token_hash;
