-- Phase 1C Reliability: Transactional Email Outbox
-- Safe to re-run: all statements are idempotent and additive.

CREATE TABLE IF NOT EXISTS email_outbox (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    email_type VARCHAR(40) NOT NULL DEFAULT 'email_verification',
    recipient_email VARCHAR(320) NOT NULL,
    recipient_name TEXT NOT NULL,
    token_ciphertext TEXT,
    status VARCHAR(24) NOT NULL DEFAULT 'pending',
    attempt_count INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 3,
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_error_code VARCHAR(64),
    provider_message_id VARCHAR(128),
    idempotency_key VARCHAR(64) NOT NULL UNIQUE,
    sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_email_outbox_status CHECK (
        status IN ('pending', 'processing', 'sent', 'failed')
    ),
    CONSTRAINT chk_email_outbox_attempts CHECK (
        attempt_count >= 0 AND max_attempts >= 1
    )
);

CREATE INDEX IF NOT EXISTS idx_email_outbox_dispatch_due
    ON email_outbox (status, next_attempt_at)
    WHERE status IN ('pending', 'processing');

CREATE INDEX IF NOT EXISTS idx_email_outbox_user_id
    ON email_outbox (user_id);
