-- Rollback 011: Remove Admin Management columns and admin_audit_logs table

BEGIN;

DROP INDEX IF EXISTS idx_admin_audit_logs_admin_user_created;
DROP INDEX IF EXISTS idx_admin_audit_logs_created_at;
DROP TABLE IF EXISTS admin_audit_logs;

ALTER TABLE itineraries
  DROP COLUMN IF EXISTS archived_at;

ALTER TABLE stays
  DROP CONSTRAINT IF EXISTS chk_stays_listing_status,
  DROP CONSTRAINT IF EXISTS chk_stays_availability_status,
  DROP COLUMN IF EXISTS updated_at,
  DROP COLUMN IF EXISTS archived_at,
  DROP COLUMN IF EXISTS listing_status,
  DROP COLUMN IF EXISTS availability_status;

COMMIT;
