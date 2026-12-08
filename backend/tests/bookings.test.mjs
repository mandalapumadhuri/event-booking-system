import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';

const require = createRequire(import.meta.url);
const request = require('supertest');
const app = require('../src/app');
const { pool } = require('../src/db/pool');

const runId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
const createdUserIds = [];
const createdEventIds = [];

let organiserToken;
let userAToken;
let userBToken;
let userAId;

async function registerTestUser(label, role = 'user') {
  const res = await request(app).post('/api/auth/register').send({
    name: `Booking Tester ${label}`,
    email: `booking_${label}_${runId}@example.com`,
    password: 'SecurePassword123',
    role,
  });
  createdUserIds.push(res.body.user.id);
  return res.body;
}

async function createTestEvent(name, capacity) {
  const res = await request(app)
    .post('/api/events')
    .set('Authorization', `Bearer ${organiserToken}`)
    .send({
      name: `${name} ${runId}`,
      description: 'Booking integration test event',
      location: 'Main Hall',
      category: 'Workshop',
      capacity,
    });
  createdEventIds.push(res.body.event.id);
  return res.body.event;
}

beforeAll(async () => {
  const org = await registerTestUser('org', 'organiser');
  organiserToken = org.token;

  const userA = await registerTestUser('userA');
  userAToken = userA.token;
  userAId = userA.user.id;

  const userB = await registerTestUser('userB');
  userBToken = userB.token;
});

afterAll(async () => {
  if (createdEventIds.length > 0) {
    await pool.query('DELETE FROM bookings WHERE event_id = ANY($1::bigint[])', [createdEventIds]);
    await pool.query('DELETE FROM holds WHERE event_id = ANY($1::bigint[])', [createdEventIds]);
    await pool.query('DELETE FROM events WHERE id = ANY($1::bigint[])', [createdEventIds]);
  }
  if (createdUserIds.length > 0) {
    await pool.query('DELETE FROM users WHERE id = ANY($1::bigint[])', [createdUserIds]);
  }
  await pool.end();
});

describe('Phase 5: Booking Confirmation, Idempotency, Cancellation & Reconciliation', () => {
  it('confirms an active hold into a booking without double-counting seats', async () => {
    const event = await createTestEvent('Confirm Test', 10);

    const holdRes = await request(app)
      .post('/api/holds')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ eventId: event.id, seatCount: 3 });
    expect(holdRes.status).toBe(201);
    const holdId = holdRes.body.hold.id;

    const idempotencyKey = crypto.randomUUID();
    const confirmRes = await request(app)
      .post('/api/bookings/confirm')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ holdId, idempotencyKey });

    expect(confirmRes.status).toBe(201);
    expect(confirmRes.body.idempotentReplay).toBe(false);
    expect(confirmRes.body.booking).toMatchObject({
      userId: userAId,
      eventId: event.id,
      holdId,
      seatCount: 3,
      idempotencyKey,
      status: 'confirmed',
    });

    // Hold should now be 'confirmed', so heldSeats = 0 and confirmedSeats = 3
    const eventRes = await request(app).get(`/api/events/${event.id}`);
    expect(eventRes.body.event).toMatchObject({
      capacity: 10,
      heldSeats: 0,
      confirmedSeats: 3,
      availableSeats: 7,
    });
  });

  it('G3: repeated confirmation with same idempotency key (sequential & concurrent) returns exact same single booking', async () => {
    const event = await createTestEvent('Idempotent Retry', 6);

    const holdRes = await request(app)
      .post('/api/holds')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ eventId: event.id, seatCount: 2 });
    const holdId = holdRes.body.hold.id;
    const key = crypto.randomUUID();

    // Concurrent identical retries fired simultaneously
    const [r1, r2, r3] = await Promise.all([
      request(app)
        .post('/api/bookings/confirm')
        .set('Authorization', `Bearer ${userAToken}`)
        .send({ holdId, idempotencyKey: key }),
      request(app)
        .post('/api/bookings/confirm')
        .set('Authorization', `Bearer ${userAToken}`)
        .send({ holdId, idempotencyKey: key }),
      request(app)
        .post('/api/bookings/confirm')
        .set('Authorization', `Bearer ${userAToken}`)
        .send({ holdId, idempotencyKey: key }),
    ]);

    expect([200, 201]).toContain(r1.status);
    expect([200, 201]).toContain(r2.status);
    expect([200, 201]).toContain(r3.status);
    expect(r1.body.booking.id).toBe(r2.body.booking.id);
    expect(r2.body.booking.id).toBe(r3.body.booking.id);

    // Subsequent sequential retry also returns exact same booking
    const replay = await request(app)
      .post('/api/bookings/confirm')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ holdId, idempotencyKey: key });
    expect(replay.status).toBe(200);
    expect(replay.body.idempotentReplay).toBe(true);
    expect(replay.body.booking.id).toBe(r1.body.booking.id);

    // Verify strictly 1 row exists in PostgreSQL
    const dbCount = await pool.query(
      'SELECT COUNT(*)::int AS count FROM bookings WHERE hold_id = $1',
      [holdId]
    );
    expect(dbCount.rows[0].count).toBe(1);
  });

  it('prevents duplicate booking when confirming same hold with a different idempotency key or reusing key for different hold', async () => {
    const event = await createTestEvent('Duplicate Guard', 8);

    const hold1 = (
      await request(app)
        .post('/api/holds')
        .set('Authorization', `Bearer ${userAToken}`)
        .send({ eventId: event.id, seatCount: 2 })
    ).body.hold;

    const hold2 = (
      await request(app)
        .post('/api/holds')
        .set('Authorization', `Bearer ${userAToken}`)
        .send({ eventId: event.id, seatCount: 2 })
    ).body.hold;

    const key1 = crypto.randomUUID();
    const firstConfirm = await request(app)
      .post('/api/bookings/confirm')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ holdId: hold1.id, idempotencyKey: key1 });
    expect(firstConfirm.status).toBe(201);

    // Same hold, different key -> 409 HOLD_ALREADY_CONFIRMED
    const dupHoldConfirm = await request(app)
      .post('/api/bookings/confirm')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ holdId: hold1.id, idempotencyKey: crypto.randomUUID() });
    expect(dupHoldConfirm.status).toBe(409);
    expect(dupHoldConfirm.body.error.code).toBe('HOLD_ALREADY_CONFIRMED');

    // Different hold, same key1 -> 409 IDEMPOTENCY_KEY_REUSED
    const reusedKeyConfirm = await request(app)
      .post('/api/bookings/confirm')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ holdId: hold2.id, idempotencyKey: key1 });
    expect(reusedKeyConfirm.status).toBe(409);
    expect(reusedKeyConfirm.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('G2: rejects confirmation of an expired hold', async () => {
    const event = await createTestEvent('Expired Confirm Reject', 5);
    const holdRes = await request(app)
      .post('/api/holds')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ eventId: event.id, seatCount: 2 });
    const holdId = holdRes.body.hold.id;

    await pool.query(
      `UPDATE holds SET expires_at = NOW() - INTERVAL '10 seconds' WHERE id = $1`,
      [holdId]
    );

    const confirmRes = await request(app)
      .post('/api/bookings/confirm')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ holdId, idempotencyKey: crypto.randomUUID() });

    expect(confirmRes.status).toBe(409);
    expect(confirmRes.body.error.code).toBe('HOLD_EXPIRED');
  });

  it('G4: blocks unauthorized hold confirmation and unauthorized booking cancellation', async () => {
    const event = await createTestEvent('Ownership Booking', 6);
    const holdRes = await request(app)
      .post('/api/holds')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ eventId: event.id, seatCount: 2 });
    const holdId = holdRes.body.hold.id;

    // User B tries to confirm User A's hold
    const unauthConfirm = await request(app)
      .post('/api/bookings/confirm')
      .set('Authorization', `Bearer ${userBToken}`)
      .send({ holdId, idempotencyKey: crypto.randomUUID() });
    expect(unauthConfirm.status).toBe(403);

    // User A confirms properly
    const okConfirm = await request(app)
      .post('/api/bookings/confirm')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ holdId, idempotencyKey: crypto.randomUUID() });
    expect(okConfirm.status).toBe(201);
    const bookingId = okConfirm.body.booking.id;

    // User B tries to cancel User A's booking
    const unauthCancel = await request(app)
      .delete(`/api/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${userBToken}`);
    expect(unauthCancel.status).toBe(403);

    // Seats are still occupied
    const eventRes = await request(app).get(`/api/events/${event.id}`);
    expect(eventRes.body.event.confirmedSeats).toBe(2);
    expect(eventRes.body.event.availableSeats).toBe(4);
  });

  it('G5: booking cancellation restores seats and reconciles inventory across lifecycle', async () => {
    const event = await createTestEvent('Reconciliation', 10);

    // 1. User A holds 4, confirms 4 -> available = 6
    const holdA = (
      await request(app)
        .post('/api/holds')
        .set('Authorization', `Bearer ${userAToken}`)
        .send({ eventId: event.id, seatCount: 4 })
    ).body.hold;
    const bookingA = (
      await request(app)
        .post('/api/bookings/confirm')
        .set('Authorization', `Bearer ${userAToken}`)
        .send({ holdId: holdA.id, idempotencyKey: crypto.randomUUID() })
    ).body.booking;

    // 2. User B holds 3 -> held = 3, confirmed = 4, available = 3
    const holdB = (
      await request(app)
        .post('/api/holds')
        .set('Authorization', `Bearer ${userBToken}`)
        .send({ eventId: event.id, seatCount: 3 })
    ).body.hold;

    let snap = (await request(app).get(`/api/events/${event.id}`)).body.event;
    expect(snap).toMatchObject({
      capacity: 10,
      heldSeats: 3,
      confirmedSeats: 4,
      availableSeats: 3,
    });
    expect(snap.availableSeats).toBe(snap.capacity - snap.heldSeats - snap.confirmedSeats);

    // 3. User A cancels bookingA -> confirmed = 0, held = 3, available = 7
    const cancelRes = await request(app)
      .delete(`/api/bookings/${bookingA.id}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.booking.status).toBe('cancelled');
    expect(cancelRes.body.booking.cancelledAt).toBeTruthy();

    snap = (await request(app).get(`/api/events/${event.id}`)).body.event;
    expect(snap).toMatchObject({
      capacity: 10,
      heldSeats: 3,
      confirmedSeats: 0,
      availableSeats: 7,
    });
    expect(snap.availableSeats).toBe(snap.capacity - snap.heldSeats - snap.confirmedSeats);

    // 4. User B cancels holdB -> held = 0, confirmed = 0, available = 10
    await request(app)
      .delete(`/api/holds/${holdB.id}`)
      .set('Authorization', `Bearer ${userBToken}`);

    snap = (await request(app).get(`/api/events/${event.id}`)).body.event;
    expect(snap).toMatchObject({
      capacity: 10,
      heldSeats: 0,
      confirmedSeats: 0,
      availableSeats: 10,
    });

    // 5. GET /api/my-bookings shows User A's records with event metadata
    const myRes = await request(app)
      .get('/api/my-bookings')
      .set('Authorization', `Bearer ${userAToken}`);
    expect(myRes.status).toBe(200);
    expect(myRes.body.bookings.some((b) => b.id === bookingA.id && b.status === 'cancelled')).toBe(
      true
    );
    expect(myRes.body.holds.some((h) => h.id === holdA.id && h.status === 'confirmed')).toBe(true);
  });
});
