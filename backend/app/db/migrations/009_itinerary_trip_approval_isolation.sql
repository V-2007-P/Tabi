-- Phase 2: Itinerary trip isolation & idempotent explicit approval
-- Safe to re-run: all statements are idempotent and additive.

ALTER TABLE itineraries
    ADD COLUMN IF NOT EXISTS trip_id VARCHAR(64),
    ADD COLUMN IF NOT EXISTS approval_idempotency_key VARCHAR(128);

CREATE UNIQUE INDEX IF NOT EXISTS uq_itineraries_thread_trip
    ON itineraries (thread_id, trip_id)
    WHERE thread_id IS NOT NULL AND trip_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_itineraries_approval_idempotency_key
    ON itineraries (approval_idempotency_key)
    WHERE approval_idempotency_key IS NOT NULL;
