-- Phase 1A: Database Foundation for Email/Password Authentication & User Ownership
-- Safe to re-run: all statements are idempotent and additive.

CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY,
    full_name TEXT NOT NULL,
    email VARCHAR(320) NOT NULL,
    password_hash TEXT NOT NULL,
    phone VARCHAR(32),
    country VARCHAR(120) NOT NULL DEFAULT 'India',
    preferred_currency VARCHAR(8) NOT NULL DEFAULT 'INR',
    email_verified BOOLEAN NOT NULL DEFAULT FALSE,
    email_verified_at TIMESTAMPTZ,
    account_status VARCHAR(24) NOT NULL DEFAULT 'pending_verification',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_users_email_normalized CHECK (email = LOWER(BTRIM(email))),
    CONSTRAINT chk_users_account_status CHECK (
        account_status IN ('pending_verification', 'active', 'suspended', 'deleted')
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_normalized
    ON users (LOWER(BTRIM(email)));

CREATE INDEX IF NOT EXISTS idx_users_account_status
    ON users (account_status)
    WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS user_sessions (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    session_token_hash VARCHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    remember_me BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user_id
    ON user_sessions (user_id);

CREATE INDEX IF NOT EXISTS idx_user_sessions_expires_at
    ON user_sessions (expires_at);

CREATE TABLE IF NOT EXISTS email_verification_tokens (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash VARCHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_verification_tokens_user_id
    ON email_verification_tokens (user_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_email_verification_active_per_user
    ON email_verification_tokens (user_id)
    WHERE used_at IS NULL;

CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash VARCHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user_id
    ON password_reset_tokens (user_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_password_reset_active_per_user
    ON password_reset_tokens (user_id)
    WHERE used_at IS NULL;

CREATE TABLE IF NOT EXISTS wishlists (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    stay_id TEXT NOT NULL REFERENCES stays(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, stay_id)
);

CREATE INDEX IF NOT EXISTS idx_wishlists_stay_id
    ON wishlists (stay_id);

ALTER TABLE bookings
    ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_bookings_user_id
    ON bookings (user_id)
    WHERE user_id IS NOT NULL;

ALTER TABLE agent_threads
    ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_agent_threads_user_id
    ON agent_threads (user_id)
    WHERE user_id IS NOT NULL;

ALTER TABLE itineraries
    ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_itineraries_user_id
    ON itineraries (user_id)
    WHERE user_id IS NOT NULL;
