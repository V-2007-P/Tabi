-- Rollback for Stage 2A Migration 003
DROP INDEX IF EXISTS idx_agent_threads_recovery_expires_at;
DROP INDEX IF EXISTS uq_agent_threads_client_request_id_hash;
ALTER TABLE agent_threads
    DROP COLUMN IF EXISTS recovery_token_enc,
    DROP COLUMN IF EXISTS recovery_secret_hash,
    DROP COLUMN IF EXISTS client_request_id_hash;

DROP INDEX IF EXISTS idx_bookings_recovery_expires_at;
DROP INDEX IF EXISTS uq_bookings_idempotency_key_hash;
ALTER TABLE bookings
    DROP COLUMN IF EXISTS recovery_expires_at,
    DROP COLUMN IF EXISTS recovery_token_enc,
    DROP COLUMN IF EXISTS recovery_secret_hash,
    DROP COLUMN IF EXISTS idempotency_key_hash;
