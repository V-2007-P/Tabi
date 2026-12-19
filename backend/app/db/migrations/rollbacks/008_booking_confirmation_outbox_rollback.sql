-- Rollback for Phase 3D.1: 008_booking_confirmation_outbox.sql

DROP INDEX IF EXISTS uq_email_outbox_booking_confirmation_booking_id;
DROP INDEX IF EXISTS idx_email_outbox_booking_id;

ALTER TABLE email_outbox DROP CONSTRAINT IF EXISTS chk_email_outbox_owner_context;

DELETE FROM email_outbox
WHERE email_type = 'booking_confirmation' OR user_id IS NULL;

ALTER TABLE email_outbox
    DROP COLUMN IF EXISTS payload_json,
    DROP COLUMN IF EXISTS booking_id;

ALTER TABLE email_outbox
    ALTER COLUMN user_id SET NOT NULL;
