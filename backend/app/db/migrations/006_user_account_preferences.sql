-- Milestone 2 Step 1: Persist user email & privacy preferences on users
-- Safe to re-run: all statements are idempotent and additive.

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS preferences JSONB NOT NULL DEFAULT '{}'::jsonb;
