-- Baseline schema matching existing event_booking_db tables.
-- Uses IF NOT EXISTS so existing tables and rows are completely preserved.

CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR NOT NULL,
  email VARCHAR NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role VARCHAR DEFAULT 'user',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT users_role_check CHECK (role IN ('user', 'organiser'))
);

CREATE TABLE IF NOT EXISTS events (
  id BIGSERIAL PRIMARY KEY,
  organiser_id BIGINT NOT NULL REFERENCES users(id),
  name VARCHAR NOT NULL,
  capacity INTEGER NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT events_capacity_check CHECK (capacity > 0)
);

CREATE TABLE IF NOT EXISTS holds (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id),
  event_id BIGINT NOT NULL REFERENCES events(id),
  seat_count INTEGER NOT NULL,
  status VARCHAR NOT NULL DEFAULT 'active',
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT holds_seat_count_check CHECK (seat_count > 0),
  CONSTRAINT holds_status_check CHECK (status IN ('active', 'confirmed', 'cancelled', 'expired'))
);

CREATE TABLE IF NOT EXISTS bookings (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id),
  event_id BIGINT NOT NULL REFERENCES events(id),
  hold_id BIGINT NOT NULL UNIQUE REFERENCES holds(id),
  seat_count INTEGER NOT NULL,
  idempotency_key VARCHAR NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT bookings_seat_count_check CHECK (seat_count > 0),
  CONSTRAINT bookings_user_id_idempotency_key_key UNIQUE (user_id, idempotency_key)
);
