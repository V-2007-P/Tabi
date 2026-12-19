-- Rollback for Milestone 2 Step 4: 007_itinerary_trip_metadata.sql

ALTER TABLE itineraries DROP CONSTRAINT IF EXISTS chk_itineraries_dates;
ALTER TABLE itineraries DROP CONSTRAINT IF EXISTS chk_itineraries_travellers;

ALTER TABLE itineraries
    DROP COLUMN IF EXISTS summary,
    DROP COLUMN IF EXISTS travellers,
    DROP COLUMN IF EXISTS check_out,
    DROP COLUMN IF EXISTS check_in,
    DROP COLUMN IF EXISTS title;
