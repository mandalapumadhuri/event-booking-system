# SeatLock — Limited-Capacity Event Booking System

A full-stack, concurrency-safe event booking application for concerts, workshops, bus reservations, and other limited-capacity events, built for the **SNOVASYS Fresher Hiring Challenge 2026**.

Unlike UI demos that check seat availability with application-level `if` statements, **SeatLock** enforces seat capacity, timed hold expiration, idempotent booking confirmation, ownership security, and inventory reconciliation directly inside **PostgreSQL transactions and row-level locks**.

---

## Technology Stack

- **Frontend:** React 18, Vite 6, React Router 7, Tailwind CSS 3, Lucide Icons
- **Backend:** Node.js, Express.js, Helmet, CORS
- **Database:** PostgreSQL 18 (`pg` / `node-postgres` with raw parameterized SQL and explicit transactions)
- **Authentication:** `bcryptjs` password hashing (cost 12) + JWT (`Authorization: Bearer` + HTTP-only `auth_token` cookie)
- **Testing:** Vitest + Supertest (real PostgreSQL integration and concurrency tests)

---

## Architecture & Critical Guarantees (G1–G5)

```text
React + Vite Frontend (frontend/)
   │  REST + JSON + Bearer JWT + crypto.randomUUID() idempotency keys
   ▼
Express API Server (backend/src/)
   ├─ /api/auth        ── Register, Login, Logout, Current User
   ├─ /api/events      ── Event Creation (organiser), Live Inventory Browsing
   ├─ /api/holds       ── Transactional Row-Locked Seat Holds & Cancellation
   └─ /api/bookings    ── Idempotent Confirmation, Cancellation & My Bookings
   │
   ▼  Explicit BEGIN / COMMIT / ROLLBACK transactions (pg Pool)
PostgreSQL (event_booking_db)
   ├─ users, events, holds, bookings, schema_migrations
   └─ Background Hold Sweeper + Query-Time TTL Checks
```

### How Each Challenge Guarantee Is Enforced

1. **G1 — Zero Overselling (`active_holds + confirmed_bookings <= capacity`):**
   - `POST /api/holds` runs inside a PostgreSQL transaction (`withTransaction`) and acquires an exclusive row lock on the target event:
     ```sql
     SELECT id, name, capacity FROM events WHERE id = $1 FOR UPDATE
     ```
   - Simultaneous requests for the **same event** queue behind this row lock in PostgreSQL. Inside the lock, stale holds are expired, occupied seats are summed, and requests exceeding `available_seats` fail with `409 Conflict`.
2. **G2 — Self-Expiring Holds:**
   - Every hold receives a server-side `expires_at = NOW() + (HOLD_TTL_SECONDS * INTERVAL '1 second')` (default `600` seconds / 10 minutes).
   - Availability queries always filter `status = 'active' AND expires_at > NOW()`, so expired holds stop counting immediately—even before the background sweeper updates their status to `'expired'`.
3. **G3 — Idempotent Booking Confirmation:**
   - `bookings` enforces `UNIQUE (user_id, idempotency_key)` and `UNIQUE (hold_id)` at the database level.
   - `POST /api/bookings/confirm` requires an `idempotencyKey` (generated once per confirmation attempt in the UI via `crypto.randomUUID()`). Retrying with the same key—even concurrently—returns the single stored booking (`200 OK`, `idempotentReplay: true`). Reusing the same key for a different `holdId` returns `409 IDEMPOTENCY_KEY_REUSED`.
4. **G4 — Backend Ownership Security:**
   - `GET /api/holds/:id`, `DELETE /api/holds/:id`, `POST /api/bookings/confirm`, and `DELETE /api/bookings/:id` lock the target row and verify `row.user_id === req.user.id` on the server, returning `403 FORBIDDEN` on unauthorized access.
5. **G5 — Exact Inventory Reconciliation:**
   - Availability is computed via separate pre-aggregated CTEs (`active_holds_agg` and `confirmed_bookings_agg`) to prevent join multiplication:
     `available_seats = capacity - held_seats - confirmed_seats`
   - Cancelling a booking marks `bookings.status = 'cancelled'` and sets `cancelled_at = NOW()`, immediately returning seats to inventory while preserving audit and idempotency history.

---

## Database Schema

### Tables
- **`users`:** `id` (`BIGSERIAL PK`), `name`, `email` (`UNIQUE`), `password_hash`, `role` (`'user' | 'organiser'`), `created_at`
- **`events`:** `id` (`BIGSERIAL PK`), `organiser_id` (`FK -> users`), `name`, `description`, `event_date`, `location`, `category`, `capacity` (`CHECK > 0`), `created_at`
- **`holds`:** `id` (`BIGSERIAL PK`), `user_id` (`FK -> users`), `event_id` (`FK -> events`), `seat_count` (`CHECK > 0`), `status` (`'active' | 'confirmed' | 'cancelled' | 'expired'`), `expires_at`, `created_at`
- **`bookings`:** `id` (`BIGSERIAL PK`), `user_id` (`FK -> users`), `event_id` (`FK -> events`), `hold_id` (`UNIQUE FK -> holds`), `seat_count` (`CHECK > 0`), `idempotency_key` (`UNIQUE (user_id, idempotency_key)`), `status` (`'confirmed' | 'cancelled'`), `cancelled_at`, `created_at`
- **`schema_migrations`:** Tracks applied SQL migrations (`001_baseline_if_missing.sql`, `002_additive_columns_and_indexes.sql`).

---

## Local Setup & Running Instructions

### 1. Prerequisites
- Node.js 18+ (tested on Node.js `v24.18.0`)
- PostgreSQL 15+ (tested on PostgreSQL 18)

### 2. Environment Variables
Copy the root `.env.example` to `.env` and fill in your PostgreSQL password and JWT secret:

```powershell
Copy-Item .env.example .env
```

Root `.env` variables:
- `PORT=5000`
- `NODE_ENV=development`
- `FRONTEND_URL=http://localhost:5173` (supports comma-separated origins in production)
- `PGHOST=localhost`
- `PGPORT=5432`
- `PGDATABASE=event_booking_db`
- `PGUSER=postgres`
- `PGPASSWORD=<your_postgres_password>`
- `DATABASE_URL=` (optional; overrides `PG*` when set on hosted platforms)
- `JWT_SECRET=<long_random_secret>`
- `JWT_EXPIRES_IN=7d`
- `HOLD_TTL_SECONDS=600`
- `HOLD_SWEEP_INTERVAL_MS=15000`

Frontend (`frontend/.env.example`):
- `VITE_API_BASE_URL=` (leave empty locally so Vite proxies `/api` to `http://localhost:5000`; set to your deployed backend URL in production).

### 3. Install Dependencies & Setup Database
```powershell
# Backend
cd backend
npm install
npm run migrate
npm run inspect-db

# Frontend
cd ../frontend
npm install
```

### 4. Run Backend & Frontend Locally
Open two terminals:

**Terminal 1 (Backend API on `http://localhost:5000`):**
```powershell
cd backend
npm run dev
```

**Terminal 2 (Frontend Vite Dev Server on `http://localhost:5173`):**
```powershell
cd frontend
npm run dev
```

---

## API Endpoints

| Method | Endpoint | Auth / Role | Description |
|---|---|---|---|
| `GET` | `/api/health` | Public | Verifies API and PostgreSQL connectivity |
| `POST` | `/api/auth/register` | Public | Registers `'user'` or `'organiser'` and returns JWT |
| `POST` | `/api/auth/login` | Public | Authenticates user and returns JWT + cookie |
| `POST` | `/api/auth/logout` | Public | Clears auth cookie |
| `GET` | `/api/auth/me` | Authenticated | Returns current signed-in user |
| `GET` | `/api/events` | Public | Lists events with live `heldSeats`, `confirmedSeats`, `availableSeats` (`?search=&category=`) |
| `GET` | `/api/events/mine` | Organiser | Lists events created by the signed-in organiser |
| `GET` | `/api/events/:id` | Public | Returns full details and live seat counts for one event |
| `POST` | `/api/events` | Organiser | Creates an event with fixed positive `capacity` |
| `POST` | `/api/holds` | Authenticated | Atomically holds `seatCount` seats under event row lock (`FOR UPDATE`) |
| `GET` | `/api/holds/:id` | Owner | Fetches hold details & status (lazily expires if past `expires_at`) |
| `DELETE` | `/api/holds/:id` | Owner | Releases an active hold back to inventory |
| `POST` | `/api/bookings/confirm` | Owner | Idempotently confirms a hold (`{ holdId, idempotencyKey }`) |
| `DELETE` | `/api/bookings/:id` | Owner | Cancels a confirmed booking and restores seats |
| `GET` | `/api/my-bookings` | Authenticated | Returns the user's holds and bookings with event details |

---

## Running Automated Tests

All integration and concurrency tests run directly against PostgreSQL and clean up only the synthetic test rows created during the run:

```powershell
cd backend
npm test
```

Test coverage (`23` tests across `4` files):
- `tests/auth.test.mjs` (`7` tests): Registration, bcrypt hashing, role checks, duplicate email `409`, login, JWT/cookie `/me`, logout.
- `tests/events.test.mjs` (`4` tests): Organiser authorization, capacity & date validation, event creation, search filtering, live availability.
- `tests/holds.test.mjs` (`6` tests): Hold TTL & inventory update, insufficient seats `409`, **10 concurrent requests racing for the last 1 seat**, **5 concurrent 2-seat requests on capacity 5**, hold expiration & seat release, hold ownership `403` & cancellation.
- `tests/bookings.test.mjs` (`6` tests): Transactional confirmation without double-counting, **concurrent & sequential idempotent retries**, duplicate confirmation / key-reuse rejection, expired hold rejection, unauthorized confirm/cancel `403`, booking cancellation & full inventory reconciliation.

Build verification for frontend:
```powershell
cd frontend
npm run build
```

---

## Deployment Instructions (Hosted PostgreSQL + Render + Vercel)

1. **Hosted PostgreSQL (Neon / Supabase / Render Postgres):**
   - Create a PostgreSQL database and copy the `DATABASE_URL` connection string.
2. **Backend (Render Web Service — or using included `render.yaml`):**
   - Root Directory: `backend`
   - Build Command: `npm install`
   - Start Command: `npm run migrate && npm start`
   - Environment Variables:
     - `NODE_ENV=production`
     - `DATABASE_URL=<hosted_postgres_url>`
     - `JWT_SECRET=<strong_random_64_char_secret>`
     - `HOLD_TTL_SECONDS=600`
     - `FRONTEND_URL=https://<your-vercel-app>.vercel.app`
3. **Frontend (Vercel / Netlify):**
   - Root Directory: `frontend`
   - Build Command: `npm run build`
   - Output Directory: `dist`
   - Environment Variable: `VITE_API_BASE_URL=https://<your-render-backend>.onrender.com`
   - SPA routing is already preconfigured via `frontend/vercel.json` and `frontend/public/_redirects`.
4. **Verify in Incognito Browser:**
   - Register an organiser, create an event (`capacity = 2`), open a second incognito session as an attendee, hold & confirm seats, verify countdown & availability updates, and test booking cancellation.
