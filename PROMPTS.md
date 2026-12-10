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

---

## Phase 5: Idempotent Booking Confirmation & Cancellation

### Implementation
- Added `backend/src/services/bookings.service.js` and `backend/src/routes/bookings.routes.js`:
  - `POST /api/bookings/confirm`: Checks `(user_id, idempotency_key)` before and after acquiring `FOR UPDATE` on the `holds` row, enforces ownership (`403 FORBIDDEN`), rejects expired/cancelled/already-confirmed holds (`409`), transitions `holds.status = 'confirmed'`, and inserts into `bookings` copying `user_id`, `event_id`, and `seat_count` from the locked hold. Rejects reusing an `idempotencyKey` for a different `holdId` with `409 IDEMPOTENCY_KEY_REUSED`.
  - `DELETE /api/bookings/:id`: Enforces ownership (`403`), sets `status = 'cancelled', cancelled_at = NOW()`, and immediately returns seats to available inventory without deleting audit/idempotency records.
  - `GET /api/my-bookings` (and `/api/bookings/mine`): Lazily expires lapsed holds for the current user and returns all holds and bookings joined with event metadata.
- **Subtle Bug Caught:** When rejecting an expired hold inside `withTransaction`, throwing `AppError` triggers a `ROLLBACK`, which would undo an `UPDATE holds SET status = 'expired'` inside the same transaction. Fixed by persisting `'expired'` via a non-throwing follow-up update after rollback while still blocking expired holds via `expires_at <= NOW()` everywhere.
- Added `backend/tests/bookings.test.mjs` (6 integration tests covering confirmation, concurrent & sequential idempotent retries, duplicate prevention, expired hold rejection, ownership rejection, cancellation & inventory reconciliation). All 23 backend tests passed.

---

## Phase 6: React + Vite + Tailwind CSS Frontend

### Implementation
- Scaffolded `frontend/` with React 18, Vite, React Router, Tailwind CSS, and `lucide-react`.
- Implemented all 8 required pages:
  - `HomePage` (`/`), `RegisterPage` (`/register`), `LoginPage` (`/login`), `EventsPage` (`/events`), `EventDetailPage` (`/events/:id`), `HoldConfirmPage` (`/holds/:id`), `MyBookingsPage` (`/my-bookings`), and `OrganiserDashboardPage` (`/organiser`).
- Added live `CountdownTimer` synced to `hold.expiresAt`, client-generated `crypto.randomUUID()` idempotency keys persisted across retries per confirmation attempt, loading skeletons, and responsive mobile navigation.
- Added `frontend/vercel.json` and `frontend/public/_redirects` for SPA deep-link routing on deployment platforms.

### Technical Decisions (Cross-Origin Incognito Compatibility)
- Modern browsers block third-party cookies in incognito mode when the frontend (e.g., Vercel) and backend (e.g., Render) are hosted on separate domains. Updated `frontend/src/api/client.js` to send `Authorization: Bearer <token>` from `localStorage` in addition to `credentials: 'include'`, and updated `backend/src/app.js` to support comma-separated `FRONTEND_URL` CORS origins.

---

## Phase 7: Documentation, Deployment Configuration & End-to-End Verification

### Deliverables Added
- Comprehensive `README.md` covering architecture, guarantees (G1–G5), database schema, local setup, API reference, automated test suite, and hosted deployment instructions.
- Added `render.yaml` blueprint so the backend can run `npm run migrate && npm start` automatically against a hosted PostgreSQL database.

### Verification Summary
- Verified all 23 backend integration and concurrency tests pass against PostgreSQL 18.
- Verified production Vite + Tailwind frontend build (`npm run build`) completes with zero errors.
- Verified live HTTP server startup and `/api/health` + `/api/events` responses against PostgreSQL while keeping pre-existing seed rows (`users: 2`, `events: 1`, `holds: 1`, `bookings: 1`) untouched.








---

## Phase 8: Interactive G1–G5 Homepage Demos, G4 Rectification & Security Hardening

### Implementation
- Made the four homepage guarantee cards interactive and keyboard accessible (`frontend/src/pages/HomePage.jsx`), opening a responsive 5-tab modal (`frontend/src/components/guarantees/GuaranteeDemoModal.jsx`) with live API-backed demos:
  - `G1OversellingDemo.jsx`: Fires concurrent `POST /api/holds` calls via `Promise.all` to demonstrate `FOR UPDATE` serialization (`201` winners vs `409 INSUFFICIENT_SEATS` rejections) with one-click cleanup.
  - `G2ExpiryDemo.jsx`: Supports short-TTL holds (`POST /api/demo/short-hold`) and standard holds with live countdown, verifying lazy expiration (`GET /api/holds/:id`), automatic seat restoration (`GET /api/events/:id`), and `409 HOLD_EXPIRED` rejection.
  - `G3IdempotencyDemo.jsx`: Demonstrates sequential and 3x concurrent confirmation retries with a shared `crypto.randomUUID()` idempotency key (`201` followed by `200 idempotentReplay: true`).
  - `G4OwnershipDemo.jsx`: Demonstrates both authorized owner verification (`200 OK`) and cross-user isolation (`403` blocked safely) via `POST /api/demo/ownership-target` without disturbing the signed-in user's session.
  - `G5ReconciliationDemo.jsx`: Displays live `available = capacity - active_holds - confirmed_bookings` metrics and stacked capacity bar from `GET /api/events/:id`.
- Added non-breaking `backend/src/routes/demo.routes.js` (`/api/demo/short-hold`, `/api/demo/ownership-target`) and `backend/tests/demo.test.mjs`.
- Added immediate JWT revocation on `POST /api/auth/logout` (`backend/migrations/003_revoked_tokens.sql`, `jti` claims in `auth.service.js`, and `revoked_tokens` lookup in `middleware/auth.js`) so logged-out Bearer tokens immediately fail with `401 TOKEN_REVOKED`.
- Created `THREATS.md` mapping all threat scenarios to server-side mitigations and Vitest integration tests.

### Issues & Corrections During Interactive Demo & Deployment
- **Auth Cookie Overwrite Rejected:** Initial idea to simulate a second user in the browser by calling `/api/auth/login` would overwrite the user's `HttpOnly` `auth_token` cookie; replaced with `/api/demo/ownership-target` so cross-user checks run against real foreign rows without touching browser auth cookies.
- **G4 UI Framing Fix:** First version of `G4OwnershipDemo.jsx` displayed red `403 FORBIDDEN` alert banners that looked like a broken state. Refactored `G4OwnershipDemo.jsx` to verify authorized owner access (`200 OK` via `Verify Own Hold`) alongside calm, clearly labeled `G4 Verified` cross-user protection checks.
- **Local vs. Hosted Verification:** Diagnosed `500` proxy errors during testing caused by backend cold-start/stopped local process, and verified live Render deployment (`seatlock-frontend-o8c3.onrender.com` and `event-booking-system-3-jwr1.onrender.com`).
