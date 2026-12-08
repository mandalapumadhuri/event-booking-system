
const { pool, withTransaction } = require('../db/pool');
const {
  holdTtlSeconds,
  holdSweepIntervalMs
} = require('../config/env');
const {
  AppError,
  parsePositiveIntId
} = require('../utils/errors');

function formatHoldRow(row) {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    eventId: String(row.event_id),
    eventName: row.event_name || undefined,
    eventDate: row.event_date || undefined,
    location: row.location || undefined,
    category: row.category || undefined,
    seatCount: Number(row.seat_count),
    status: row.status,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  };
}

async function createHold(userId, { eventId, seatCount }) {
  const cleanEventId = parsePositiveIntId(eventId, 'eventId');
  const parsedSeats = Number(seatCount);

  if (
    !Number.isInteger(parsedSeats) ||
    parsedSeats <= 0 ||
    parsedSeats > 10000
  ) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'seatCount must be a positive integer between 1 and 10,000'
    );
  }

  return withTransaction(async (client) => {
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
           WHERE event_id = $1
             AND status = 'active'
             AND expires_at > NOW()
         ), 0)::int AS held_seats,
         COALESCE((
           SELECT SUM(seat_count)
           FROM bookings
           WHERE event_id = $1
             AND status = 'confirmed'
         ), 0)::int AS confirmed_seats`,
      [cleanEventId]
    );

    const {
      held_seats: heldSeats,
      confirmed_seats: confirmedSeats
    } = occupancyRes.rows[0];

    const availableSeats =
      Number(event.capacity) -
      Number(heldSeats) -
      Number(confirmedSeats);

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

    const ttl =
      Number.isInteger(holdTtlSeconds) && holdTtlSeconds > 0
        ? holdTtlSeconds
        : 600;

    const holdRes = await client.query(
      `INSERT INTO holds
       (user_id, event_id, seat_count, status, expires_at)
       VALUES ($1, $2, $3, 'active',
       NOW() + ($4 * INTERVAL '1 second'))
       RETURNING id, user_id, event_id, seat_count,
       status, expires_at, created_at`,
      [userId, cleanEventId, parsedSeats, ttl]
    );

    const hold = formatHoldRow(holdRes.rows[0]);
    hold.eventName = event.name;

    return hold;
  });
}

async function getHoldById(userId, rawHoldId) {
  const holdId = parsePositiveIntId(rawHoldId, 'holdId');

  return withTransaction(async (client) => {
    const res = await client.query(
      `SELECT
         h.id, h.user_id, h.event_id, h.seat_count,
         h.status, h.expires_at, h.created_at,
         e.name AS event_name,
         e.event_date, e.location, e.category,
         (h.expires_at <= NOW()) AS is_past_expiry
       FROM holds h
       JOIN events e ON e.id = h.event_id
       WHERE h.id = $1
       FOR UPDATE OF h`,
      [holdId]
    );

    if (res.rows.length === 0) {
      throw new AppError(404, 'HOLD_NOT_FOUND', 'Hold not found');
    }

    const row = res.rows[0];

    if (String(row.user_id) !== String(userId)) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You do not have permission to access this hold'
      );
    }

    if (row.status === 'active' && row.is_past_expiry) {
      await client.query(
        `UPDATE holds SET status = 'expired' WHERE id = $1`,
        [holdId]
      );
      row.status = 'expired';
    }

    return formatHoldRow(row);
  });
}

async function cancelHold(userId, rawHoldId) {
  const holdId = parsePositiveIntId(rawHoldId, 'holdId');

  return withTransaction(async (client) => {
    const res = await client.query(
      `SELECT
         id, user_id, event_id, seat_count,
         status, expires_at, created_at,
         (expires_at <= NOW()) AS is_past_expiry
       FROM holds
       WHERE id = $1
       FOR UPDATE`,
      [holdId]
    );

    if (res.rows.length === 0) {
      throw new AppError(404, 'HOLD_NOT_FOUND', 'Hold not found');
    }

    const hold = res.rows[0];

    if (String(hold.user_id) !== String(userId)) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You can only cancel your own holds'
      );
    }

    if (hold.status === 'confirmed') {
      throw new AppError(
        409,
        'HOLD_ALREADY_CONFIRMED',
        'Cannot cancel a hold that has already been confirmed into a booking'
      );
    }

    if (
      hold.status === 'expired' ||
      (hold.status === 'active' && hold.is_past_expiry)
    ) {
      if (hold.status === 'active') {
        await client.query(
          `UPDATE holds SET status = 'expired' WHERE id = $1`,
          [holdId]
        );
      }

      throw new AppError(
        409,
        'HOLD_EXPIRED',
        'This hold has already expired'
      );
    }

    if (hold.status === 'cancelled') {
      return formatHoldRow(hold);
    }

    const updatedRes = await client.query(
      `UPDATE holds
       SET status = 'cancelled'
       WHERE id = $1
       RETURNING id, user_id, event_id, seat_count,
       status, expires_at, created_at`,
      [holdId]
    );

    return formatHoldRow(updatedRes.rows[0]);
  });
}

async function expireStaleHolds() {
  const res = await pool.query(
    `UPDATE holds
     SET status = 'expired'
     WHERE status = 'active'
       AND expires_at <= NOW()
     RETURNING id`
  );

  return res.rowCount || 0;
}

function startHoldSweeper() {
  const intervalMs =
    Number(holdSweepIntervalMs) > 0
      ? Number(holdSweepIntervalMs)
      : 15000;

  const timer = setInterval(async () => {
    try {
      const expiredCount = await expireStaleHolds();

      if (expiredCount > 0) {
        console.log(
          `Hold sweeper: expired ${expiredCount} stale hold(s).`
        );
      }
    } catch (err) {
      console.error('Hold expiration sweeper error:', err);
      console.error('Error code:', err.code);
      console.error('Error detail:', err.detail);
      console.error('Error stack:', err.stack);
    }
  }, intervalMs);

  if (typeof timer.unref === 'function') {
    timer.unref();
  }

  return timer;
}

module.exports = {
  createHold,
  getHoldById,
  cancelHold,
  expireStaleHolds,
  startHoldSweeper,
};
