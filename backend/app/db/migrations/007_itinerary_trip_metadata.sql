-- Milestone 2 Step 4: Add optional trip metadata columns to itineraries
-- Safe to re-run: all statements are idempotent and additive.

ALTER TABLE itineraries
    ADD COLUMN IF NOT EXISTS title VARCHAR(160),
    ADD COLUMN IF NOT EXISTS check_in DATE,
    ADD COLUMN IF NOT EXISTS check_out DATE,
    ADD COLUMN IF NOT EXISTS travellers INTEGER,
    ADD COLUMN IF NOT EXISTS summary VARCHAR(600);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_itineraries_travellers'
    ) THEN
        ALTER TABLE itineraries
            ADD CONSTRAINT chk_itineraries_travellers
            CHECK (travellers IS NULL OR (travellers >= 1 AND travellers <= 20));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_itineraries_dates'
    ) THEN
        ALTER TABLE itineraries
            ADD CONSTRAINT chk_itineraries_dates
            CHECK (check_in IS NULL OR check_out IS NULL OR check_out > check_in);
    END IF;
END $$;
