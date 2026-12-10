# Threat Model & Security Verification (`THREATS.md`)

This document outlines the primary security, concurrency, and data-integrity threats against **SeatLock**, how each threat is mitigated in code and PostgreSQL, and which automated tests verify the protection.

---

## 1. Concurrency Race Condition / Seat Overselling (G1)
- **Threat:** Multiple attendees submit simultaneous `POST /api/holds` requests for the last remaining seats, bypassing naive `if (available >= requested)` application checks and driving booked seats above `event.capacity`.
- **Mitigation:**
  - `backend/src/services/holds.service.js` executes `createHold` inside an explicit PostgreSQL transaction (`withTransaction`) and acquires an exclusive row-level lock on the target event:
    `SELECT id, name, capacity FROM events WHERE id = $1 FOR UPDATE`
  - Inside the lock, lapsed holds are expired, active holds and confirmed bookings are summed, and requests exceeding `availableSeats` fail with `409 INSUFFICIENT_SEATS`.
  - `backend/src/routes/demo.routes.js` (`POST /api/demo/short-hold`) uses the exact same `FOR UPDATE` locking and capacity check.
- **Automated Tests:**
  - `backend/tests/holds.test.mjs`:
    - *"rejects holding more seats than available (insufficient availability)"*
    - *"G1: prevents overselling when 10 concurrent requests race for the last seat"*
    - *"G1: prevents overselling under multi-seat concurrent requests (5 requests x 2 seats for capacity 5)"*

---

## 2. Unauthenticated Access & Role Escalation (G1 — Server-Side Authorisation)
- **Threat:** A client omits credentials, forges an arbitrary role (`"superadmin"` or `"organiser"`), or calls organiser-only endpoints (`POST /api/events`, `GET /api/events/mine`) with a standard `'user'` account.
- **Mitigation:**
  - `backend/src/middleware/auth.js` verifies JWT signatures on every protected route via `authenticate` and verifies role membership server-side via `requireRole('organiser')`.
  - `backend/src/services/auth.service.js` restricts registration roles to `ALLOWED_ROLES = new Set(['user', 'organiser'])` and hashes passwords with `bcryptjs` (cost 12); `password_hash` is never serialized in responses.
  - All SQL queries are parameterized (`$1, $2, ...`) to prevent SQL injection.
- **Automated Tests:**
  - `backend/tests/auth.test.mjs`: role validation (`400` on `'superadmin'`), invalid/missing JWT rejection (`401`), password hashing verification.
  - `backend/tests/events.test.mjs`: verifies `'user'` role is blocked from `POST /api/events` and `GET /api/events/mine` with `403 FORBIDDEN`.

---

## 3. Stale Session / Token Replay After Logout (G2 — Immediate Revocation)
- **Threat:** After a user logs out (`POST /api/auth/logout`), a captured `Authorization: Bearer <token>` JWT could still be replayed until its 7-day `exp` timestamp if logout only cleared cookies.
- **Mitigation:**
  - `backend/migrations/003_revoked_tokens.sql` adds the `revoked_tokens (jti, user_id, expires_at, revoked_at)` table.
  - `backend/src/services/auth.service.js` embeds a unique `jti` (`crypto.randomUUID()`) in every signed JWT and provides `revokeToken(token)`.
  - `backend/src/routes/auth.routes.js` (`POST /api/auth/logout`) extracts the Bearer or cookie token, persists its `jti` in `revoked_tokens`, and clears `auth_token`.
  - `backend/src/middleware/auth.js` (`authenticate`) rejects any token whose `jti` exists in `revoked_tokens` with `401 TOKEN_REVOKED`.
- **Automated Tests:**
  - `backend/tests/auth.test.mjs`: *"POST /api/auth/logout clears auth_token cookie and immediately revokes Bearer JWT"* (verifies both `GET /api/auth/me` and `POST /api/holds` reject a logged-out Bearer token with `401 TOKEN_REVOKED`).

---

## 4. Stuck Seats from Abandoned Checkouts & Confirming Expired Holds (G2 — Hold Expiration)
- **Threat:** Users reserve seats and abandon checkout, starving inventory indefinitely, or submit `POST /api/bookings/confirm` after `expires_at` has passed.
- **Mitigation:**
  - `POST /api/holds` assigns server-side `expires_at = NOW() + (HOLD_TTL_SECONDS * INTERVAL '1 second')`.
  - Availability queries in `events.service.js` and `holds.service.js` always filter `status = 'active' AND expires_at > NOW()`, so seats become available immediately at expiration regardless of sweeper timing.
  - `confirmHoldBooking` (`bookings.service.js`) rejects expired holds with `409 HOLD_EXPIRED` and persists `'expired'` outside the rolled-back transaction so status stays accurate.
- **Automated Tests:**
  - `backend/tests/holds.test.mjs`: *"G2: expired holds automatically release seats back into available inventory"*
  - `backend/tests/bookings.test.mjs`: *"G2: rejects confirmation of an expired hold"*
  - `backend/tests/demo.test.mjs`: short-TTL hold creation and capacity enforcement.

---

## 5. Duplicate Bookings on Network Retries & Key Reuse (G3 — Idempotency)
- **Threat:** Double-clicks, flaky mobile networks, or concurrent retry storms fire `POST /api/bookings/confirm` multiple times, creating duplicate bookings or reusing one idempotency key to hijack another hold.
- **Mitigation:**
  - PostgreSQL enforces `UNIQUE (user_id, idempotency_key)` and `UNIQUE (hold_id)` on `bookings`.
  - `confirmHoldBooking` (`bookings.service.js`) checks `(user_id, idempotency_key)` before and after acquiring `FOR UPDATE` on the hold row, returning `200 OK` (`idempotentReplay: true`) for matching retries and `409 IDEMPOTENCY_KEY_REUSED` / `409 HOLD_ALREADY_CONFIRMED` for mismatched attempts.
- **Automated Tests:**
  - `backend/tests/bookings.test.mjs`:
    - *"G3: repeated confirmation with same idempotency key (sequential & concurrent) returns exact same single booking"*
    - *"prevents duplicate booking when confirming same hold with a different idempotency key or reusing key for different hold"*

---

## 6. Cross-User Insecure Direct Object Reference / IDOR (G4 — Owner-Only Access)
- **Threat:** An authenticated attacker enumerates sequential `holdId` or `bookingId` integers to read, confirm, or cancel another user's hold or booking.
- **Mitigation:**
  - `getHoldById`, `cancelHold` (`holds.service.js`), `confirmHoldBooking`, and `cancelBooking` (`bookings.service.js`) lock the target row and enforce `String(row.user_id) !== String(userId)` -> `403 FORBIDDEN` on the server before revealing state or applying mutations.
  - `GET /api/events/mine` scopes results strictly to `organiser_id = req.user.id`.
  - `POST /api/demo/ownership-target` only returns non-sensitive foreign hold/booking IDs for the interactive G4 demo and never returns credentials, emails, or tokens; mutations on those IDs still fail with `403 FORBIDDEN`.
- **Automated Tests:**
  - `backend/tests/holds.test.mjs`: *"G4: prevents users from viewing or cancelling another user’s hold"*
  - `backend/tests/bookings.test.mjs`: *"G4: blocks unauthorized hold confirmation and unauthorized booking cancellation"*
  - `backend/tests/demo.test.mjs`: *"POST /api/demo/ownership-target returns foreign hold & booking that fail with 403 FORBIDDEN"*

---

## 7. Inventory Counter Drift & Join Multiplication (G5 — Reconciliation)
- **Threat:** Mutating a cached `available_seats` column on every hold/confirm/cancel can drift under failures, or joining `holds` and `bookings` directly in SQL can multiply row counts.
- **Mitigation:**
  - `events.service.js` computes availability dynamically via two separate pre-aggregated CTEs (`active_holds_agg` and `confirmed_bookings_agg`):
    `available_seats = capacity - held_seats - confirmed_seats`.
  - Booking cancellation (`DELETE /api/bookings/:id`) transitions `bookings.status = 'cancelled'` and sets `cancelled_at = NOW()`, immediately returning seats to inventory while retaining audit and idempotency records.
- **Automated Tests:**
  - `backend/tests/bookings.test.mjs`: *"G5: booking cancellation restores seats and reconciles inventory across lifecycle"*
