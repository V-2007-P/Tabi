-- Stage 2A Recovery Hardening: Hashed Recovery Identifiers & AES-256-GCM Recovery Ciphertext
-- Safe to re-run: all statements are idempotent and additive.

ALTER TABLE bookings
    ADD COLUMN IF NOT EXISTS idempotency_key_hash VARCHAR(64),
    ADD COLUMN IF NOT EXISTS recovery_secret_hash VARCHAR(64),
    ADD COLUMN IF NOT EXISTS recovery_token_enc TEXT,
    ADD COLUMN IF NOT EXISTS recovery_expires_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS uq_bookings_idempotency_key_hash
    ON bookings (idempotency_key_hash)
    WHERE idempotency_key_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_bookings_recovery_expires_at
    ON bookings (recovery_expires_at)
    WHERE recovery_token_enc IS NOT NULL;

ALTER TABLE agent_threads
    ADD COLUMN IF NOT EXISTS client_request_id_hash VARCHAR(64),
    ADD COLUMN IF NOT EXISTS recovery_secret_hash VARCHAR(64),
    ADD COLUMN IF NOT EXISTS recovery_token_enc TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_agent_threads_client_request_id_hash
    ON agent_threads (client_request_id_hash)
    WHERE client_request_id_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_agent_threads_recovery_expires_at
    ON agent_threads (client_request_expires_at)
    WHERE recovery_token_enc IS NOT NULL;
