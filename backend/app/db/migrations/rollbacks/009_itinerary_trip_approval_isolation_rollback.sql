-- Rollback for Phase 2: 009_itinerary_trip_approval_isolation.sql

DROP INDEX IF EXISTS uq_itineraries_approval_idempotency_key;
DROP INDEX IF EXISTS uq_itineraries_thread_trip;

ALTER TABLE itineraries
    DROP COLUMN IF EXISTS approval_idempotency_key,
    DROP COLUMN IF EXISTS trip_id;
