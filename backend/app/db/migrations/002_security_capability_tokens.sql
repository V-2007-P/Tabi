-- Stage 2A: Capability Token Columns & Agent Thread Ownership Table
-- Safe to re-run: all statements are idempotent and additive.

ALTER TABLE bookings
    ADD COLUMN IF NOT EXISTS access_token_hash VARCHAR(64),
    ADD COLUMN IF NOT EXISTS token_expires_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS token_revoked_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS thread_id TEXT;

CREATE INDEX IF NOT EXISTS idx_bookings_thread_id
    ON bookings (thread_id)
    WHERE thread_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS agent_threads (
    thread_id TEXT PRIMARY KEY,
    owner_token_hash VARCHAR(64) NOT NULL,
    client_request_id VARCHAR(64) UNIQUE,
    client_request_expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_agent_threads_expires_at
    ON agent_threads (expires_at);
