-- Rollback for Phase 1A Migration 004

DROP INDEX IF EXISTS idx_itineraries_user_id;
ALTER TABLE itineraries DROP COLUMN IF EXISTS user_id;

DROP INDEX IF EXISTS idx_agent_threads_user_id;
ALTER TABLE agent_threads DROP COLUMN IF EXISTS user_id;

DROP INDEX IF EXISTS idx_bookings_user_id;
ALTER TABLE bookings DROP COLUMN IF EXISTS user_id;

DROP TABLE IF EXISTS wishlists;
DROP TABLE IF EXISTS password_reset_tokens;
DROP TABLE IF EXISTS email_verification_tokens;
DROP TABLE IF EXISTS user_sessions;
DROP TABLE IF EXISTS users;
