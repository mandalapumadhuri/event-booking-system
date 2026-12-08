-- Rollback script for 001_baseline_if_missing.sql
-- WARNING: Dropping baseline tables removes all data.
-- Only run this in a disposable/fresh environment (never on a database with preserved data).

BEGIN;

DROP TABLE IF EXISTS bookings;
DROP TABLE IF EXISTS holds;
DROP TABLE IF EXISTS events;
DROP TABLE IF EXISTS users;

DELETE FROM schema_migrations
WHERE version = '001_baseline_if_missing.sql';

COMMIT;
