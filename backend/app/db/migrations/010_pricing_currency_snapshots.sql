-- Phase 3 Stage 1: Pricing, currency provenance, and immutable booking/itinerary snapshots
-- Safe to re-run: all statements are idempotent and additive.

ALTER TABLE stays
    ADD COLUMN IF NOT EXISTS currency VARCHAR(8) NOT NULL DEFAULT 'USD',
    ADD COLUMN IF NOT EXISTS price_source VARCHAR(16) NOT NULL DEFAULT 'demo',
    ADD COLUMN IF NOT EXISTS cleaning_fee_override INTEGER,
    ADD COLUMN IF NOT EXISTS cleaning_fee_source VARCHAR(16) NOT NULL DEFAULT 'demo';

ALTER TABLE room_types
    ADD COLUMN IF NOT EXISTS currency VARCHAR(8) NOT NULL DEFAULT 'USD',
    ADD COLUMN IF NOT EXISTS price_source VARCHAR(16) NOT NULL DEFAULT 'demo';

ALTER TABLE bookings
    ADD COLUMN IF NOT EXISTS currency VARCHAR(8) NOT NULL DEFAULT 'USD',
    ADD COLUMN IF NOT EXISTS price_source VARCHAR(16) NOT NULL DEFAULT 'demo',
    ADD COLUMN IF NOT EXISTS subtotal_snapshot INTEGER,
    ADD COLUMN IF NOT EXISTS cleaning_fee_source VARCHAR(16) NOT NULL DEFAULT 'demo',
    ADD COLUMN IF NOT EXISTS tax_amount_snapshot INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS display_currency VARCHAR(8),
    ADD COLUMN IF NOT EXISTS fx_rate_snapshot NUMERIC(12,6),
    ADD COLUMN IF NOT EXISTS fx_provider VARCHAR(32),
    ADD COLUMN IF NOT EXISTS fx_as_of TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS display_total_snapshot INTEGER;

ALTER TABLE booking_rooms
    ADD COLUMN IF NOT EXISTS currency VARCHAR(8) NOT NULL DEFAULT 'USD';

ALTER TABLE itineraries
    ADD COLUMN IF NOT EXISTS currency VARCHAR(8) NOT NULL DEFAULT 'USD',
    ADD COLUMN IF NOT EXISTS accommodation_cost INTEGER,
    ADD COLUMN IF NOT EXISTS accommodation_currency VARCHAR(8),
    ADD COLUMN IF NOT EXISTS accommodation_price_source VARCHAR(16) NOT NULL DEFAULT 'demo',
    ADD COLUMN IF NOT EXISTS local_spend_estimate INTEGER,
    ADD COLUMN IF NOT EXISTS local_spend_currency VARCHAR(8),
    ADD COLUMN IF NOT EXISTS local_spend_price_source VARCHAR(16) NOT NULL DEFAULT 'indicative';

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_stays_price_source') THEN
        ALTER TABLE stays
            ADD CONSTRAINT chk_stays_price_source
            CHECK (price_source IN ('demo', 'indicative', 'actual'));
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_stays_cleaning_fee_override') THEN
        ALTER TABLE stays
            ADD CONSTRAINT chk_stays_cleaning_fee_override
            CHECK (cleaning_fee_override IS NULL OR cleaning_fee_override >= 0);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_stays_cleaning_fee_source') THEN
        ALTER TABLE stays
            ADD CONSTRAINT chk_stays_cleaning_fee_source
            CHECK (cleaning_fee_source IN ('demo', 'indicative', 'actual'));
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_room_types_price_source') THEN
        ALTER TABLE room_types
            ADD CONSTRAINT chk_room_types_price_source
            CHECK (price_source IN ('demo', 'indicative', 'actual'));
    END IF;
END $$;
