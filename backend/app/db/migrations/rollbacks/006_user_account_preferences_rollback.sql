-- Rollback for Milestone 2 Step 1: 006_user_account_preferences.sql
ALTER TABLE users
    DROP COLUMN IF EXISTS preferences;
