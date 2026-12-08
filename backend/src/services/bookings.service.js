const { pool, withTransaction } = require('../db/pool');
const { AppError, parsePositiveIntId } = require('../utils/errors');

function formatBookingRow(row) {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    eventId: String(row.event_id),
    holdId: String(row.hold_id),
    seatCount: Number(row.seat_count),
    idempotencyKey: row.idempotency_key,
    status: row.status,
    cancelledAt: row.cancelled_at,
    createdAt: row.created_at,
    eventName: row.event_name || undefined,
    eventDate: row.event_date || undefined,
    location: row.location || undefined,
    category: row.category || undefined,
  };
}

function formatUserHoldRow(row) {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    eventId: String(row.event_id),
    seatCount: Number(row.seat_count),
    status: row.status,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    eventName: row.event_name || undefined,
    eventDate: row.event_date || undefined,
    location: row.location || undefined,
    category: row.category || undefined,
  };
}

async function fetchBookingWithEvent(client, bookingId) {
  const res = await client.query(
    `SELECT
       b.id, b.user_id, b.event_id, b.hold_id, b.seat_count, b.idempotency_key,
       b.status, b.cancelled_at, b.created_at,
       e.name AS event_name, e.event_date, e.location, e.category
     FROM bookings b
     JOIN events e ON e.id = b.event_id
     WHERE b.id = $1`,
    [bookingId]
  );
  return res.rows.length > 0 ? formatBookingRow(res.rows[0]) : null;
}

async function findExistingIdempotentBooking(client, userId, idempotencyKey) {
  const res = await client.query(
    `SELECT
       b.id, b.user_id, b.event_id, b.hold_id, b.seat_count, b.idempotency_key,
       b.status, b.cancelled_at, b.created_at,
       e.name AS event_name, e.event_date, e.location, e.category
     FROM bookings b
     JOIN events e ON e.id = b.event_id
     WHERE b.user_id = $1 AND b.idempotency_key = $2`,
    [userId, idempotencyKey]
  );
  return res.rows.length > 0 ? formatBookingRow(res.rows[0]) : null;
}

async function confirmHoldBooking(userId, { holdId, idempotencyKey }) {
  const cleanHoldId = parsePositiveIntId(holdId, 'holdId');
  const cleanKey = typeof idempotencyKey === 'string' ? idempotencyKey.trim() : '';

  if (!cleanKey || cleanKey.length > 255) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'idempotencyKey is required and must be at most 255 characters'
    );
  }

  let expiredHoldToPersist = false;

  try {
    return await withTransaction(async (client) => {
      // G3: Check if this (user_id, idempotency_key) already succeeded before locking holds
      const existingBeforeLock = await findExistingIdempotentBooking(client, userId, cleanKey);
      if (existingBeforeLock) {
        if (String(existingBeforeLock.holdId) !== String(cleanHoldId)) {
          throw new AppError(
            409,
            'IDEMPOTENCY_KEY_REUSED',
            'Idempotency key was already used for a different hold'
          );
        }
        return { booking: existingBeforeLock, idempotentReplay: true };
      }

      // G1 / G4: Lock the target hold row exclusively
      const holdRes = await client.query(
        `SELECT
           id, user_id, event_id, seat_count, status, expires_at,
           (expires_at <= NOW()) AS is_past_expiry
         FROM holds
         WHERE id = $1
         FOR UPDATE`,
        [cleanHoldId]
      );

      if (holdRes.rows.length === 0) {
        throw new AppError(404, 'HOLD_NOT_FOUND', 'Hold not found');
      }

      const hold = holdRes.rows[0];

      // G4: Backend ownership check
      if (String(hold.user_id) !== String(userId)) {
        throw new AppError(403, 'FORBIDDEN', 'You can only confirm your own holds');
      }

      // Re-check idempotency after acquiring the lock (handles concurrent identical retries)
      const existingAfterLock = await findExistingIdempotentBooking(client, userId, cleanKey);
      if (existingAfterLock) {
        if (String(existingAfterLock.holdId) !== String(cleanHoldId)) {
          throw new AppError(
            409,
            'IDEMPOTENCY_KEY_REUSED',
            'Idempotency key was already used for a different hold'
          );
        }
        return { booking: existingAfterLock, idempotentReplay: true };
      }

      if (hold.status === 'confirmed') {
        throw new AppError(
          409,
          'HOLD_ALREADY_CONFIRMED',
          'This hold has already been confirmed into a booking'
        );
      }

      if (hold.status === 'cancelled') {
        throw new AppError(409, 'HOLD_CANCELLED', 'Cancelled holds cannot be confirmed');
      }

      // G2: Expired holds cannot be confirmed
      if (hold.status === 'expired' || (hold.status === 'active' && hold.is_past_expiry)) {
        expiredHoldToPersist = hold.status === 'active';
        throw new AppError(409, 'HOLD_EXPIRED', 'Cannot confirm an expired hold');
      }

      // Atomic transition: mark hold confirmed and create booking copying fields from locked hold
      await client.query(
        `UPDATE holds
         SET status = 'confirmed'
         WHERE id = $1 AND status = 'active'`,
        [cleanHoldId]
      );

      const insertRes = await client.query(
        `INSERT INTO bookings (user_id, event_id, hold_id, seat_count, idempotency_key, status)
         VALUES ($1, $2, $3, $4, $5, 'confirmed')
         RETURNING id`,
        [hold.user_id, hold.event_id, hold.id, hold.seat_count, cleanKey]
      );

      const booking = await fetchBookingWithEvent(client, insertRes.rows[0].id);
      return { booking, idempotentReplay: false };
    });
  } catch (err) {
    if (expiredHoldToPersist) {
      await pool
        .query(
          `UPDATE holds SET status = 'expired' WHERE id = $1 AND status = 'active' AND expires_at <= NOW()`,
          [cleanHoldId]
        )
        .catch(() => {});
    }
    throw err;
  }
}

async function cancelBooking(userId, rawBookingId) {
  const bookingId = parsePositiveIntId(rawBookingId, 'bookingId');

  return withTransaction(async (client) => {
    const res = await client.query(
      `SELECT id, user_id, event_id, hold_id, seat_count, idempotency_key, status, cancelled_at, created_at
       FROM bookings
       WHERE id = $1
       FOR UPDATE`,
      [bookingId]
    );

    if (res.rows.length === 0) {
      throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found');
    }

    const booking = res.rows[0];

    // G4: Backend ownership check
    if (String(booking.user_id) !== String(userId)) {
      throw new AppError(403, 'FORBIDDEN', 'You can only cancel your own bookings');
    }

    if (booking.status === 'cancelled') {
      return fetchBookingWithEvent(client, bookingId);
    }

    await client.query(
      `UPDATE bookings
       SET status = 'cancelled',
           cancelled_at = NOW()
       WHERE id = $1`,
      [bookingId]
    );

    return fetchBookingWithEvent(client, bookingId);
  });
}

async function getMyBookingsAndHolds(userId) {
  return withTransaction(async (client) => {
    // G2: Ensure expired holds for this user reflect 'expired' immediately on view
    await client.query(
      `UPDATE holds
       SET status = 'expired'
       WHERE user_id = $1
         AND status = 'active'
         AND expires_at <= NOW()`,
      [userId]
    );

    const holdsRes = await client.query(
      `SELECT
         h.id, h.user_id, h.event_id, h.seat_count, h.status, h.expires_at, h.created_at,
         e.name AS event_name, e.event_date, e.location, e.category
       FROM holds h
       JOIN events e ON e.id = h.event_id
       WHERE h.user_id = $1
       ORDER BY h.created_at DESC, h.id DESC`,
      [userId]
    );

    const bookingsRes = await client.query(
      `SELECT
         b.id, b.user_id, b.event_id, b.hold_id, b.seat_count, b.idempotency_key,
         b.status, b.cancelled_at, b.created_at,
         e.name AS event_name, e.event_date, e.location, e.category
       FROM bookings b
       JOIN events e ON e.id = b.event_id
       WHERE b.user_id = $1
       ORDER BY b.created_at DESC, b.id DESC`,
      [userId]
    );

    return {
      holds: holdsRes.rows.map(formatUserHoldRow),
      bookings: bookingsRes.rows.map(formatBookingRow),
    };
  });
}

module.exports = {
  confirmHoldBooking,
  cancelBooking,
  getMyBookingsAndHolds,
};
