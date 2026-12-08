# AI Prompts, Corrections & Technical Decisions (`PROMPTS.md`)

This document tracks the development process, prompts, issues encountered, corrections made, and key architectural decisions throughout the SNOVASYS Fresher Hiring Challenge 2026.

---

## Phase 0: Workspace Inspection & Setup

### Initial Findings
- Inspected `C:\Event_Boooking_System`: directory was empty with no existing `.git` repository or code files.
- Verified local environment: Node.js `v24.18.0`, npm `11.16.0`, Git `2.52.0`, PostgreSQL 18 running on `localhost:5432` with existing database `event_booking_db`.
- Inspected existing `event_booking_db` schema via `backend/scripts/inspect-db.js`:
  - `users` (2 rows): `id` (`bigint`), `name`, `email` (UNIQUE), `password_hash`, `role` (`'user' | 'organiser'`), `created_at`.
  - `events` (1 row): `id` (`bigint`), `organiser_id` (FK -> `users.id`), `name`, `capacity` (`> 0`), `created_at`.
  - `holds` (1 row): `id` (`bigint`), `user_id` (FK), `event_id` (FK), `seat_count` (`> 0`), `status` (`'active' | 'confirmed' | 'cancelled' | 'expired'`), `expires_at`, `created_at`.
  - `bookings` (1 row): `id` (`bigint`), `user_id` (FK), `event_id` (FK), `hold_id` (UNIQUE FK -> `holds.id`), `seat_count` (`> 0`), `idempotency_key` (UNIQUE `(user_id, idempotency_key)`), `created_at`.
- **Schema gaps discovered during inspection:**
  - `events` lacks `description`, `event_date`, `location`, and `category` columns required for full event details.
  - `bookings` lacks `status` (`'confirmed' | 'cancelled'`) and `cancelled_at` columns needed to cancel bookings non-destructively while displaying cancelled booking history.
  - Only PK/UNIQUE indexes exist; composite lookup indexes on `(event_id, status, expires_at)` and `user_id` should be added non-destructively.

### Technical Decisions
1. **Raw Parameterized SQL with `pg` (`node-postgres`) instead of an ORM:**
   - Chosen so PostgreSQL transactions (`BEGIN` / `COMMIT` / `ROLLBACK`), row-level locking (`SELECT ... FOR UPDATE`), `CHECK` constraints, and uniqueness guarantees are explicit, auditable, and easy to explain during technical evaluation.
2. **Environment Security First:**
   - Initialized Git and `.gitignore` before creating `.env` so database credentials and JWT secrets are never committed.
3. **Configurable Hold TTL:**
   - Default hold expiration set to `600` seconds (10 minutes) via `HOLD_TTL_SECONDS` environment variable.

---

## Phase 1: Schema Audit, Additive Migrations & Rollback Safety

### Audit Findings & Corrections
- Audited `backend/scripts/inspect-db.js` and fixed identifier quoting (`quoteIdent` escaping `"`), PostgreSQL transaction-level `BEGIN READ ONLY`, base-table column filtering, and the `pg_constraint` join on `conrelid` so constraints from multiple tables cannot collide.
- Read-only integrity inspection of existing data revealed a pre-existing mismatch in `event_booking_db`: `bookings` row `1` (`seat_count = 10`) references `holds` row `1` (`seat_count = 5`, `status = 'active'`, `expires_at <= NOW()`). We preserved all existing rows (`users: 2`, `events: 1`, `holds: 1`, `bookings: 1`) untouched and designed Phase 4–5 application transactions to copy `user_id`, `event_id`, and `seat_count` directly from the locked `holds` row while transitioning `holds.status` to `'confirmed'`.

### Migration Design Decisions
- Created `001_baseline_if_missing.sql` (`CREATE TABLE IF NOT EXISTS` matching existing tables) so fresh deployments initialize cleanly without affecting existing tables.
- Created `002_additive_columns_and_indexes.sql` adding `events` metadata (`description`, `event_date`, `location`, `category`), `bookings` cancellation fields (`status`, `cancelled_at`, `bookings_status_check`), and 5 composite/FK lookup indexes.
- Created explicit rollback SQL scripts under `backend/migrations/rollback/` (`*.down.sql`), kept outside the top-level `migrations/` directory so `migrate.js` never auto-executes them.

---

## Phase 2: Backend Foundation & Authentication

### Implementation
- Added Express app (`backend/src/app.js`), server lifecycle (`backend/src/server.js`), centralized error handling (`backend/src/utils/errors.js`), JWT + HTTP-only cookie auth middleware (`backend/src/middleware/auth.js`), and auth service/routes (`POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, plus `GET /api/health`).
- Password hashing uses `bcryptjs` (cost factor 12), emails are trimmed and lowercased, and `password_hash` is never returned in API responses.
- Preserved existing `users.role` domain (`'user' | 'organiser'`).

### Issues & Corrections
- **Vitest CommonJS import error:** Initially created `vitest.config.js` and `tests/auth.test.js` using `require('vitest')`, which Vitest 2.1.9 rejects in CJS modules. Converted test files to ESM (`.mjs`) using `createRequire` to import the CommonJS Express `app` and `pool`. All 7 integration tests passed against PostgreSQL (`2.90s`).

---

## Phase 3: Event Management & Live Inventory API

### Implementation
- Added `backend/src/services/events.service.js` and `backend/src/routes/events.routes.js`:
  - `POST /api/events` (authenticated `organiser` role only; validates name, positive integer capacity, optional description/location/category/eventDate).
  - `GET /api/events` (supports `search` and `category` query parameters) and `GET /api/events/:id`.
  - `GET /api/events/mine` (organiser dashboard endpoint listing only the signed-in organiser's events).
- Computed live inventory in SQL using separate pre-aggregated CTEs (`active_holds_agg` filtering `status = 'active' AND expires_at > NOW()`, and `confirmed_bookings_agg` filtering `status = 'confirmed'`) so joining `holds` and `bookings` never causes row-multiplication overcounts, maintaining `available_seats = capacity - held_seats - confirmed_seats`.
- Added `backend/tests/events.test.mjs` (4 integration tests); all 11 backend tests passed.

---

## Phase 4: Seat Holds, Expiration & Concurrency Safety

### Implementation
- Added `backend/src/services/holds.service.js` and `backend/src/routes/holds.routes.js`:
  - `POST /api/holds`: Acquires `SELECT ... FROM events WHERE id = $1 FOR UPDATE` inside a PostgreSQL transaction, expires stale holds for that event, computes `held_seats + confirmed_seats`, rejects insufficient capacity with `409 INSUFFICIENT_SEATS`, and creates a hold with server-assigned `expires_at = NOW() + (HOLD_TTL_SECONDS * INTERVAL '1 second')`.
  - `GET /api/holds/:id` & `DELETE /api/holds/:id`: Enforce `hold.user_id === req.user.id` (`403 FORBIDDEN` otherwise) and lazily expire lapsed holds.
  - Background expiration sweeper (`startHoldSweeper` using `.unref()` and cleared on graceful shutdown) periodically marks stale active holds as `'expired'`.
- Added `backend/tests/holds.test.mjs` (6 integration tests, including 10 simultaneous requests racing for 1 seat and 5x2-seat concurrent requests against capacity 5). All 17 backend tests passed.




