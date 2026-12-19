-- Phase 3D.1: Support guest & authenticated booking confirmation emails in email_outbox
-- Preserves user_id NOT NULL for auth emails via chk_email_outbox_owner_context.

ALTER TABLE email_outbox
    ALTER COLUMN user_id DROP NOT NULL;

ALTER TABLE email_outbox
    ADD COLUMN IF NOT EXISTS booking_id UUID REFERENCES bookings(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS payload_json JSONB;

CREATE INDEX IF NOT EXISTS idx_email_outbox_booking_id
    ON email_outbox (booking_id)
    WHERE booking_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_email_outbox_booking_confirmation_booking_id
    ON email_outbox (booking_id)
    WHERE email_type = 'booking_confirmation' AND booking_id IS NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_email_outbox_owner_context'
    ) THEN
        ALTER TABLE email_outbox
            ADD CONSTRAINT chk_email_outbox_owner_context
            CHECK (
                (email_type IN ('email_verification', 'password_reset') AND user_id IS NOT NULL)
                OR (email_type = 'booking_confirmation' AND booking_id IS NOT NULL)
            );
    END IF;
END $$;
