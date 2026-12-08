-- Additive, non-destructive schema extensions for event metadata,
-- non-destructive booking cancellation, and concurrency/lookup indexes.

ALTER TABLE events
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS event_date TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS location VARCHAR(255),
  ADD COLUMN IF NOT EXISTS category VARCHAR(100) DEFAULT 'General';

ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'confirmed',
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class rel ON rel.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = rel.relnamespace
    WHERE n.nspname = 'public'
      AND rel.relname = 'bookings'
      AND c.conname = 'bookings_status_check'
  ) THEN
    ALTER TABLE bookings
      ADD CONSTRAINT bookings_status_check CHECK (status IN ('confirmed', 'cancelled'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_events_organiser_id
  ON events(organiser_id);

CREATE INDEX IF NOT EXISTS idx_holds_event_status_expires
  ON holds(event_id, status, expires_at);

CREATE INDEX IF NOT EXISTS idx_holds_user_id
  ON holds(user_id);

CREATE INDEX IF NOT EXISTS idx_bookings_event_status
  ON bookings(event_id, status);

CREATE INDEX IF NOT EXISTS idx_bookings_user_id
  ON bookings(user_id);
