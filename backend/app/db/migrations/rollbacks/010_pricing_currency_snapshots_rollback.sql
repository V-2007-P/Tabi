-- Rollback for Phase 3 Stage 1: 010_pricing_currency_snapshots.sql

ALTER TABLE stays
    DROP CONSTRAINT IF EXISTS chk_stays_cleaning_fee_source,
    DROP CONSTRAINT IF EXISTS chk_stays_cleaning_fee_override,
    DROP CONSTRAINT IF EXISTS chk_stays_price_source;

ALTER TABLE room_types
    DROP CONSTRAINT IF EXISTS chk_room_types_price_source;

ALTER TABLE itineraries
    DROP COLUMN IF EXISTS local_spend_price_source,
    DROP COLUMN IF EXISTS local_spend_currency,
    DROP COLUMN IF EXISTS local_spend_estimate,
    DROP COLUMN IF EXISTS accommodation_price_source,
    DROP COLUMN IF EXISTS accommodation_currency,
    DROP COLUMN IF EXISTS accommodation_cost,
    DROP COLUMN IF EXISTS currency;

ALTER TABLE booking_rooms
    DROP COLUMN IF EXISTS currency;

ALTER TABLE bookings
    DROP COLUMN IF EXISTS display_total_snapshot,
    DROP COLUMN IF EXISTS fx_as_of,
    DROP COLUMN IF EXISTS fx_provider,
    DROP COLUMN IF EXISTS fx_rate_snapshot,
    DROP COLUMN IF EXISTS display_currency,
    DROP COLUMN IF EXISTS tax_amount_snapshot,
    DROP COLUMN IF EXISTS cleaning_fee_source,
    DROP COLUMN IF EXISTS subtotal_snapshot,
    DROP COLUMN IF EXISTS price_source,
    DROP COLUMN IF EXISTS currency;

ALTER TABLE room_types
    DROP COLUMN IF EXISTS price_source,
    DROP COLUMN IF EXISTS currency;

ALTER TABLE stays
    DROP COLUMN IF EXISTS cleaning_fee_source,
    DROP COLUMN IF EXISTS cleaning_fee_override,
    DROP COLUMN IF EXISTS price_source,
    DROP COLUMN IF EXISTS currency;
