const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const express = require('express');
const { withTransaction } = require('../db/pool');
const { authenticate } = require('../middleware/auth');
const { AppError, asyncHandler, parsePositiveIntId } = require('../utils/errors');

const router = express.Router();

router.use(authenticate);

function formatHoldRow(row, eventName) {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    eventId: String(row.event_id),
    eventName: eventName || undefined,
    seatCount: Number(row.seat_count),
    status: row.status,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  };
}

/**
 * POST /api/demo/short-hold
 * Creates a real PostgreSQL row-locked hold with a short TTL (5-60s, default 12s)
 * so users can observe G2 hold expiration and automatic seat release in real time.
 */
router.post(
  '/short-hold',
  asyncHandler(async (req, res) => {
    const { eventId, seatCount = 1, ttlSeconds = 12 } = req.body || {};
    const cleanEventId = parsePositiveIntId(eventId, 'eventId');
    const parsedSeats = Number(seatCount);
    const parsedTtl = Number(ttlSeconds);

    if (!Number.isInteger(parsedSeats) || parsedSeats <= 0 || parsedSeats > 100) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'seatCount must be a positive integer between 1 and 100'
      );
    }

    if (!Number.isInteger(parsedTtl) || parsedTtl < 5 || parsedTtl > 60) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'ttlSeconds must be an integer between 5 and 60'
      );
    }

    const hold = await withTransaction(async (client) => {
      const eventRes = await client.query(
        `SELECT id, name, capacity
         FROM events
         WHERE id = $1
         FOR UPDATE`,
        [cleanEventId]
      );

      if (eventRes.rows.length === 0) {
        throw new AppError(404, 'EVENT_NOT_FOUND', 'Event not found');
      }

      const event = eventRes.rows[0];

      await client.query(
        `UPDATE holds
         SET status = 'expired'
         WHERE event_id = $1
           AND status = 'active'
           AND expires_at <= NOW()`,
        [cleanEventId]
      );

      const occupancyRes = await client.query(
        `SELECT
           COALESCE((
             SELECT SUM(seat_count)
             FROM holds
             WHERE event_id = $1 AND status = 'active' AND expires_at > NOW()
           ), 0)::int AS held_seats,
           COALESCE((
             SELECT SUM(seat_count)
             FROM bookings
             WHERE event_id = $1 AND status = 'confirmed'
           ), 0)::int AS confirmed_seats`,
        [cleanEventId]
      );

      const { held_seats: heldSeats, confirmed_seats: confirmedSeats } = occupancyRes.rows[0];
      const availableSeats = Number(event.capacity) - heldSeats - confirmedSeats;

      if (parsedSeats > availableSeats) {
        throw new AppError(
          409,
          'INSUFFICIENT_SEATS',
          availableSeats <= 0
            ? 'No seats are currently available for this event'
            : `Only ${availableSeats} seat(s) available`,
          {
            availableSeats: Math.max(0, availableSeats),
            requestedSeats: parsedSeats,
          }
        );
      }

      const holdRes = await client.query(
        `INSERT INTO holds (user_id, event_id, seat_count, status, expires_at)
         VALUES ($1, $2, $3, 'active', NOW() + ($4 * INTERVAL '1 second'))
         RETURNING id, user_id, event_id, seat_count, status, expires_at, created_at`,
        [req.user.id, cleanEventId, parsedSeats, parsedTtl]
      );

      return formatHoldRow(holdRes.rows[0], event.name);
    });

    res.status(201).json({ hold });
  })
);

/**
 * POST /api/demo/ownership-target
 * Returns real hold & booking IDs owned by a different user so the caller can
 * test G4 ownership checks against /api/holds/:id and /api/bookings/* and observe
 * authentic 403 FORBIDDEN responses without altering live seat availability.
 */
router.post(
  '/ownership-target',
  asyncHandler(async (req, res) => {
    const result = await withTransaction(async (client) => {
      const existingHoldRes = await client.query(
        `SELECT h.id, h.user_id, h.event_id, h.status, u.name AS owner_name
         FROM holds h
         JOIN users u ON u.id = h.user_id
         WHERE h.user_id <> $1
         ORDER BY h.id DESC
         LIMIT 1`,
        [req.user.id]
      );

      const existingBookingRes = await client.query(
        `SELECT b.id, b.user_id, b.event_id, b.status, u.name AS owner_name
         FROM bookings b
         JOIN users u ON u.id = b.user_id
         WHERE b.user_id <> $1
         ORDER BY b.id DESC
         LIMIT 1`,
        [req.user.id]
      );

      let targetHold = existingHoldRes.rows[0] || null;
      let targetBooking = existingBookingRes.rows[0] || null;

      if (!targetHold || !targetBooking) {
        let otherUserRes = await client.query(
          `SELECT id, name FROM users WHERE id <> $1 ORDER BY id ASC LIMIT 1`,
          [req.user.id]
        );

        let otherUser = otherUserRes.rows[0];
        if (!otherUser) {
          const randomSecret = crypto.randomBytes(24).toString('hex');
          const passwordHash = await bcrypt.hash(randomSecret, 10);
          const seedRes = await client.query(
            `INSERT INTO users (name, email, password_hash, role)
             VALUES ('Demo Peer User', 'demo-peer@seatlock.local', $1, 'user')
             ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
             RETURNING id, name`,
            [passwordHash]
          );
          otherUser = seedRes.rows[0];
        }

        const eventRes = await client.query(
          `SELECT id FROM events ORDER BY id ASC LIMIT 1`
        );
        if (eventRes.rows.length === 0) {
          throw new AppError(
            404,
            'EVENT_NOT_FOUND',
            'At least one event is required to demonstrate cross-user ownership'
          );
        }
        const eventId = eventRes.rows[0].id;

        if (!targetHold) {
          const insHold = await client.query(
            `INSERT INTO holds (user_id, event_id, seat_count, status, expires_at)
             VALUES ($1, $2, 1, 'expired', NOW() - INTERVAL '1 minute')
             RETURNING id, user_id, event_id, status`,
            [otherUser.id, eventId]
          );
          targetHold = { ...insHold.rows[0], owner_name: otherUser.name };
        }

        if (!targetBooking) {
          const insConfirmedHold = await client.query(
            `INSERT INTO holds (user_id, event_id, seat_count, status, expires_at)
             VALUES ($1, $2, 1, 'confirmed', NOW() + INTERVAL '5 minutes')
             RETURNING id`,
            [otherUser.id, eventId]
          );
          const insBooking = await client.query(
            `INSERT INTO bookings (user_id, event_id, hold_id, seat_count, idempotency_key, status, cancelled_at)
             VALUES ($1, $2, $3, 1, $4, 'cancelled', NOW())
             RETURNING id, user_id, event_id, status`,
            [
              otherUser.id,
              eventId,
              insConfirmedHold.rows[0].id,
              `demo-ownership-${crypto.randomUUID()}`,
            ]
          );
          targetBooking = { ...insBooking.rows[0], owner_name: otherUser.name };
        }
      }

      return {
        targetHold: {
          id: String(targetHold.id),
          eventId: String(targetHold.event_id),
          status: targetHold.status,
          ownerLabel: `${targetHold.owner_name} (User #${targetHold.user_id})`,
        },
        targetBooking: {
          id: String(targetBooking.id),
          eventId: String(targetBooking.event_id),
          status: targetBooking.status,
          ownerLabel: `${targetBooking.owner_name} (User #${targetBooking.user_id})`,
        },
      };
    });

    res.status(200).json(result);
  })
);

module.exports = router;
