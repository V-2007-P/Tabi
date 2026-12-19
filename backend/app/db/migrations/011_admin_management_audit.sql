-- Migration 011: Admin Management & Tamper-Resistant Audit Logs
-- Adds soft-archive & listing/availability fields to stays, soft-archive to itineraries,
-- and creates admin_audit_logs for recording all administrative mutations.

BEGIN;

ALTER TABLE stays
  ADD COLUMN IF NOT EXISTS availability_status VARCHAR(24) NOT NULL DEFAULT 'available',
  ADD COLUMN IF NOT EXISTS listing_status VARCHAR(24) NOT NULL DEFAULT 'published',
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_stays_availability_status'
  ) THEN
    ALTER TABLE stays
      ADD CONSTRAINT chk_stays_availability_status
      CHECK (availability_status IN ('available', 'unavailable'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_stays_listing_status'
  ) THEN
    ALTER TABLE stays
      ADD CONSTRAINT chk_stays_listing_status
      CHECK (listing_status IN ('published', 'draft'));
  END IF;
END $$;

ALTER TABLE itineraries
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ NULL;

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  admin_email VARCHAR(320) NOT NULL,
  action VARCHAR(80) NOT NULL,
  target_type VARCHAR(40) NOT NULL,
  target_id VARCHAR(128) NOT NULL,
  result VARCHAR(24) NOT NULL CHECK (result IN ('success', 'rejected', 'error')),
  detail TEXT NULL,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at
  ON admin_audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_admin_user_created
  ON admin_audit_logs (admin_user_id, created_at DESC);

COMMIT;
