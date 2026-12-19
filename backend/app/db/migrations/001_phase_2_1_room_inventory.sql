-- Phase 2.1: Room Inventory Schema, Idempotency Safeguards & Non-Destructive Backfill
-- Safe to re-run: all DDL and backfill statements are idempotent.

CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1. Create room_types table
CREATE TABLE IF NOT EXISTS room_types (
    id TEXT PRIMARY KEY,
    stay_id TEXT NOT NULL REFERENCES stays(id) ON DELETE CASCADE,
    slug TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    max_guests INTEGER NOT NULL CHECK (max_guests >= 1),
    total_units INTEGER NOT NULL CHECK (total_units >= 1),
    price_per_night INTEGER NOT NULL CHECK (price_per_night >= 0),
    is_entire_property BOOLEAN NOT NULL DEFAULT FALSE,
    amenities JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_room_types_stay_slug UNIQUE (stay_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_room_types_stay_id ON room_types (stay_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_room_types_entire_property_per_stay
    ON room_types (stay_id)
    WHERE is_entire_property = TRUE;

-- 2. Extend bookings with idempotency & fee snapshot columns
ALTER TABLE bookings
    ADD COLUMN IF NOT EXISTS cleaning_fee_snapshot INTEGER NOT NULL DEFAULT 45,
    ADD COLUMN IF NOT EXISTS service_fee_snapshot INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128),
    ADD COLUMN IF NOT EXISTS idempotency_request_hash VARCHAR(64);

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_bookings_dates_valid') THEN
        ALTER TABLE bookings ADD CONSTRAINT chk_bookings_dates_valid CHECK (check_out > check_in);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_bookings_guests') THEN
        ALTER TABLE bookings ADD CONSTRAINT chk_bookings_guests CHECK (guests >= 1);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_bookings_nights') THEN
        ALTER TABLE bookings ADD CONSTRAINT chk_bookings_nights CHECK (nights >= 1);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_bookings_stay_dates_active
    ON bookings (stay_id, check_in, check_out)
    WHERE status != 'cancelled';

CREATE UNIQUE INDEX IF NOT EXISTS uq_bookings_idempotency_key
    ON bookings (idempotency_key)
    WHERE idempotency_key IS NOT NULL;

-- 3. Create booking_rooms allocation table
CREATE TABLE IF NOT EXISTS booking_rooms (
    id UUID PRIMARY KEY,
    booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
    room_type_id TEXT NOT NULL REFERENCES room_types(id) ON DELETE RESTRICT,
    units_booked INTEGER NOT NULL CHECK (units_booked >= 1),
    guests_allocated INTEGER NOT NULL CHECK (guests_allocated >= 1),
    nightly_rate_snapshot INTEGER NOT NULL CHECK (nightly_rate_snapshot >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_booking_rooms_booking_room_type UNIQUE (booking_id, room_type_id)
);

CREATE INDEX IF NOT EXISTS idx_booking_rooms_room_type_id ON booking_rooms (room_type_id);

-- 4. Backfill existing single-unit stays into room_types (1 entire-property unit each, zero fabricated rooms)
INSERT INTO room_types (
    id,
    stay_id,
    slug,
    name,
    description,
    max_guests,
    total_units,
    price_per_night,
    is_entire_property,
    amenities
)
SELECT
    'rt-' || s.id,
    s.id,
    'entire-property',
    'Entire Property',
    s.summary,
    s.max_guests,
    1,
    s.price_per_night,
    TRUE,
    s.amenities
FROM stays s
WHERE NOT EXISTS (
    SELECT 1 FROM room_types rt WHERE rt.stay_id = s.id
)
ON CONFLICT DO NOTHING;

-- 5. Backfill fee snapshots on existing bookings without altering total_price or id
UPDATE bookings b
SET
    cleaning_fee_snapshot = CASE
        WHEN b.total_price >= (s.price_per_night * b.nights + 45) THEN 45
        ELSE 0
    END,
    service_fee_snapshot = GREATEST(
        0,
        b.total_price - (s.price_per_night * b.nights) - CASE
            WHEN b.total_price >= (s.price_per_night * b.nights + 45) THEN 45
            ELSE 0
        END
    )
FROM stays s
WHERE b.stay_id = s.id
  AND b.service_fee_snapshot = 0
  AND NOT EXISTS (SELECT 1 FROM booking_rooms br WHERE br.booking_id = b.id);

-- 6. Backfill booking_rooms for existing bookings (1 entire-property unit per legacy booking)
INSERT INTO booking_rooms (
    id,
    booking_id,
    room_type_id,
    units_booked,
    guests_allocated,
    nightly_rate_snapshot
)
SELECT
    (
        substr(md5(b.id::text || ':' || rt.id), 1, 8) || '-' ||
        substr(md5(b.id::text || ':' || rt.id), 9, 4) || '-' ||
        substr(md5(b.id::text || ':' || rt.id), 13, 4) || '-' ||
        substr(md5(b.id::text || ':' || rt.id), 17, 4) || '-' ||
        substr(md5(b.id::text || ':' || rt.id), 21, 12)
    )::uuid,
    b.id,
    rt.id,
    1,
    b.guests,
    s.price_per_night
FROM bookings b
JOIN stays s ON s.id = b.stay_id
JOIN room_types rt ON rt.stay_id = s.id AND rt.is_entire_property = TRUE
WHERE NOT EXISTS (
    SELECT 1 FROM booking_rooms br WHERE br.booking_id = b.id
)
ON CONFLICT (booking_id, room_type_id) DO NOTHING;
