CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS stays (
    id TEXT PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    location TEXT NOT NULL,
    category TEXT NOT NULL,
    badge TEXT NOT NULL DEFAULT '',
    price_per_night INTEGER NOT NULL,
    currency VARCHAR(8) NOT NULL DEFAULT 'USD',
    price_source VARCHAR(16) NOT NULL DEFAULT 'demo',
    cleaning_fee_override INTEGER,
    cleaning_fee_source VARCHAR(16) NOT NULL DEFAULT 'demo',
    rating DOUBLE PRECISION NOT NULL DEFAULT 0,
    review_count INTEGER NOT NULL DEFAULT 0,
    max_guests INTEGER NOT NULL DEFAULT 2,
    bedrooms INTEGER NOT NULL DEFAULT 1,
    bathrooms INTEGER NOT NULL DEFAULT 1,
    summary TEXT NOT NULL,
    description TEXT NOT NULL,
    highlights JSONB NOT NULL DEFAULT '[]'::jsonb,
    amenities JSONB NOT NULL DEFAULT '[]'::jsonb,
    suggested_activities JSONB NOT NULL DEFAULT '[]'::jsonb,
    images JSONB NOT NULL DEFAULT '{}'::jsonb,
    coordinates JSONB NOT NULL DEFAULT '{}'::jsonb,
    vibe_tags JSONB NOT NULL DEFAULT '[]'::jsonb,
    house_rules JSONB NOT NULL DEFAULT '[]'::jsonb,
    check_in_out JSONB NOT NULL DEFAULT '{}'::jsonb,
    host JSONB NOT NULL DEFAULT '{}'::jsonb,
    embedding vector(768),
    embedding_provider VARCHAR(32) NOT NULL DEFAULT 'local-deterministic',
    availability_status VARCHAR(24) NOT NULL DEFAULT 'available' CHECK (availability_status IN ('available', 'unavailable')),
    listing_status VARCHAR(24) NOT NULL DEFAULT 'published' CHECK (listing_status IN ('published', 'draft')),
    archived_at TIMESTAMPTZ NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE stays ADD COLUMN IF NOT EXISTS embedding_provider VARCHAR(32) NOT NULL DEFAULT 'local-deterministic';
CREATE INDEX IF NOT EXISTS idx_stays_embedding_provider ON stays (embedding_provider);

CREATE INDEX IF NOT EXISTS idx_stays_category ON stays (category);
CREATE INDEX IF NOT EXISTS idx_stays_price ON stays (price_per_night);

CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS room_types (
    id TEXT PRIMARY KEY,
    stay_id TEXT NOT NULL REFERENCES stays(id) ON DELETE CASCADE,
    slug TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    max_guests INTEGER NOT NULL CHECK (max_guests >= 1),
    total_units INTEGER NOT NULL CHECK (total_units >= 1),
    price_per_night INTEGER NOT NULL CHECK (price_per_night >= 0),
    currency VARCHAR(8) NOT NULL DEFAULT 'USD',
    price_source VARCHAR(16) NOT NULL DEFAULT 'demo',
    is_entire_property BOOLEAN NOT NULL DEFAULT FALSE,
    amenities JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_room_types_stay_slug UNIQUE (stay_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_room_types_stay_id ON room_types (stay_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_room_types_entire_property_per_stay
    ON room_types (stay_id)
    WHERE is_entire_property = TRUE;

CREATE TABLE IF NOT EXISTS bookings (
    id UUID PRIMARY KEY,
    stay_id TEXT NOT NULL REFERENCES stays(id) ON DELETE CASCADE,
    guest_name TEXT NOT NULL,
    guest_email TEXT NOT NULL,
    check_in DATE NOT NULL,
    check_out DATE NOT NULL,
    guests INTEGER NOT NULL CHECK (guests >= 1),
    nights INTEGER NOT NULL CHECK (nights >= 1),
    cleaning_fee_snapshot INTEGER NOT NULL DEFAULT 45 CHECK (cleaning_fee_snapshot >= 0),
    service_fee_snapshot INTEGER NOT NULL DEFAULT 0 CHECK (service_fee_snapshot >= 0),
    total_price INTEGER NOT NULL CHECK (total_price >= 0),
    currency VARCHAR(8) NOT NULL DEFAULT 'USD',
    price_source VARCHAR(16) NOT NULL DEFAULT 'demo',
    subtotal_snapshot INTEGER,
    cleaning_fee_source VARCHAR(16) NOT NULL DEFAULT 'demo',
    tax_amount_snapshot INTEGER NOT NULL DEFAULT 0,
    display_currency VARCHAR(8),
    fx_rate_snapshot NUMERIC(12,6),
    fx_provider VARCHAR(32),
    fx_as_of TIMESTAMPTZ,
    display_total_snapshot INTEGER,
    status TEXT NOT NULL DEFAULT 'confirmed',
    idempotency_key VARCHAR(128),
    idempotency_request_hash VARCHAR(64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_bookings_dates_valid CHECK (check_out > check_in)
);

CREATE INDEX IF NOT EXISTS idx_bookings_stay_id ON bookings (stay_id);
CREATE INDEX IF NOT EXISTS idx_bookings_stay_dates_active
    ON bookings (stay_id, check_in, check_out)
    WHERE status != 'cancelled';
CREATE UNIQUE INDEX IF NOT EXISTS uq_bookings_idempotency_key
    ON bookings (idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS booking_rooms (
    id UUID PRIMARY KEY,
    booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
    room_type_id TEXT NOT NULL REFERENCES room_types(id) ON DELETE RESTRICT,
    units_booked INTEGER NOT NULL CHECK (units_booked >= 1),
    guests_allocated INTEGER NOT NULL CHECK (guests_allocated >= 1),
    nightly_rate_snapshot INTEGER NOT NULL CHECK (nightly_rate_snapshot >= 0),
    currency VARCHAR(8) NOT NULL DEFAULT 'USD',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_booking_rooms_booking_room_type UNIQUE (booking_id, room_type_id)
);

CREATE INDEX IF NOT EXISTS idx_booking_rooms_room_type_id ON booking_rooms (room_type_id);

CREATE TABLE IF NOT EXISTS itineraries (
    id UUID PRIMARY KEY,
    booking_id UUID REFERENCES bookings(id) ON DELETE SET NULL,
    stay_id TEXT NOT NULL REFERENCES stays(id) ON DELETE CASCADE,
    thread_id TEXT,
    trip_id VARCHAR(64),
    approval_idempotency_key VARCHAR(128),
    title VARCHAR(160),
    check_in DATE,
    check_out DATE,
    travellers INTEGER,
    summary VARCHAR(600),
    days JSONB NOT NULL DEFAULT '[]'::jsonb,
    estimated_budget INTEGER NOT NULL DEFAULT 0,
    currency VARCHAR(8) NOT NULL DEFAULT 'USD',
    accommodation_cost INTEGER,
    accommodation_currency VARCHAR(8),
    accommodation_price_source VARCHAR(16) NOT NULL DEFAULT 'demo',
    local_spend_estimate INTEGER,
    local_spend_currency VARCHAR(8),
    local_spend_price_source VARCHAR(16) NOT NULL DEFAULT 'indicative',
    email_sent BOOLEAN NOT NULL DEFAULT FALSE,
    archived_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_itineraries_stay_id ON itineraries (stay_id);
CREATE INDEX IF NOT EXISTS idx_itineraries_thread_id ON itineraries (thread_id);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_user_id UUID NULL,
    admin_email VARCHAR(320) NOT NULL,
    action VARCHAR(80) NOT NULL,
    target_type VARCHAR(40) NOT NULL,
    target_id VARCHAR(128) NOT NULL,
    result VARCHAR(24) NOT NULL CHECK (result IN ('success', 'rejected', 'error')),
    detail TEXT NULL,
    metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at ON admin_audit_logs (created_at DESC);
