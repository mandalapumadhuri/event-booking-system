-- Rollback script for 002_additive_columns_and_indexes.sql
-- Removes only the additive columns, constraint, and indexes added in 002.
-- Preserves all original tables and existing records in users, events, holds, and bookings.

BEGIN;

DROP INDEX IF EXISTS idx_events_organiser_id;
DROP INDEX IF EXISTS idx_holds_event_status_expires;
DROP INDEX IF EXISTS idx_holds_user_id;
DROP INDEX IF EXISTS idx_bookings_event_status;
DROP INDEX IF EXISTS idx_bookings_user_id;

ALTER TABLE bookings
  DROP CONSTRAINT IF EXISTS bookings_status_check,
  DROP COLUMN IF EXISTS cancelled_at,
  DROP COLUMN IF EXISTS status;

ALTER TABLE events
  DROP COLUMN IF EXISTS category,
  DROP COLUMN IF EXISTS location,
  DROP COLUMN IF EXISTS event_date,
  DROP COLUMN IF EXISTS description;

DELETE FROM schema_migrations
WHERE version = '002_additive_columns_and_indexes.sql';

COMMIT;
