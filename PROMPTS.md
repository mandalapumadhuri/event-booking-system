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
