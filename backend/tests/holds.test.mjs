import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const request = require('supertest');
const app = require('../src/app');
const { pool } = require('../src/db/pool');
const { expireStaleHolds } = require('../src/services/holds.service');

const runId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
const createdUserIds = [];
const createdEventIds = [];

let organiserToken;
let userAToken;
let userBToken;

async function registerTestUser(label, role = 'user') {
  const res = await request(app).post('/api/auth/register').send({
    name: `Hold Tester ${label}`,
    email: `hold_${label}_${runId}@example.com`,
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
      description: 'Concurrency & hold test event',
      location: 'Test Venue',
      category: 'Concert',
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

  const userB = await registerTestUser('userB');
  userBToken = userB.token;
});

afterAll(async () => {
  if (createdEventIds.length > 0) {
    await pool.query('DELETE FROM holds WHERE event_id = ANY($1::bigint[])', [createdEventIds]);
    await pool.query('DELETE FROM events WHERE id = ANY($1::bigint[])', [createdEventIds]);
  }
  if (createdUserIds.length > 0) {
    await pool.query('DELETE FROM users WHERE id = ANY($1::bigint[])', [createdUserIds]);
  }
  await pool.end();
});

describe('Phase 4: Seat Holds, Expiration & Concurrency Guarantees', () => {
  it('places a hold with server-assigned TTL and updates live event availability', async () => {
    const event = await createTestEvent('Hold Basic', 10);

    const holdRes = await request(app)
      .post('/api/holds')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ eventId: event.id, seatCount: 4 });

    expect(holdRes.status).toBe(201);
    const hold = holdRes.body.hold;
    expect(hold.seatCount).toBe(4);
    expect(hold.status).toBe('active');

    const ttlMs = new Date(hold.expiresAt).getTime() - Date.now();
    expect(ttlMs).toBeGreaterThan(580_000);
    expect(ttlMs).toBeLessThanOrEqual(610_000);

    const eventRes = await request(app).get(`/api/events/${event.id}`);
    expect(eventRes.status).toBe(200);
    expect(eventRes.body.event).toMatchObject({
      capacity: 10,
      heldSeats: 4,
      confirmedSeats: 0,
      availableSeats: 6,
    });
  });

  it('rejects holding more seats than available (insufficient availability)', async () => {
    const event = await createTestEvent('Insufficient Test', 3);

    const first = await request(app)
      .post('/api/holds')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ eventId: event.id, seatCount: 2 });
    expect(first.status).toBe(201);

    const tooMany = await request(app)
      .post('/api/holds')
      .set('Authorization', `Bearer ${userBToken}`)
      .send({ eventId: event.id, seatCount: 2 });

    expect(tooMany.status).toBe(409);
    expect(tooMany.body.error.code).toBe('INSUFFICIENT_SEATS');
    expect(tooMany.body.error.details.availableSeats).toBe(1);
  });

  it('G1: prevents overselling when 10 concurrent requests race for the last seat', async () => {
    const event = await createTestEvent('Last Seat Race', 1);

    const tokens = [userAToken, userBToken, organiserToken];
    const requests = Array.from({ length: 10 }, (_, idx) =>
      request(app)
        .post('/api/holds')
        .set('Authorization', `Bearer ${tokens[idx % tokens.length]}`)
        .send({ eventId: event.id, seatCount: 1 })
    );

    const responses = await Promise.all(requests);
    const succeeded = responses.filter((r) => r.status === 201);
    const rejected = responses.filter((r) => r.status === 409);

    expect(succeeded).toHaveLength(1);
    expect(rejected).toHaveLength(9);

    const eventRes = await request(app).get(`/api/events/${event.id}`);
    expect(eventRes.body.event).toMatchObject({
      capacity: 1,
      heldSeats: 1,
      confirmedSeats: 0,
      availableSeats: 0,
    });
  });

  it('G1: prevents overselling under multi-seat concurrent requests (5 requests x 2 seats for capacity 5)', async () => {
    const event = await createTestEvent('Multi Seat Race', 5);

    const requests = Array.from({ length: 5 }, (_, idx) =>
      request(app)
        .post('/api/holds')
        .set('Authorization', `Bearer ${idx % 2 === 0 ? userAToken : userBToken}`)
        .send({ eventId: event.id, seatCount: 2 })
    );

    const responses = await Promise.all(requests);
    const succeeded = responses.filter((r) => r.status === 201);
    const rejected = responses.filter((r) => r.status === 409);

    expect(succeeded).toHaveLength(2);
    expect(rejected).toHaveLength(3);

    const eventRes = await request(app).get(`/api/events/${event.id}`);
    expect(eventRes.body.event).toMatchObject({
      capacity: 5,
      heldSeats: 4,
      confirmedSeats: 0,
      availableSeats: 1,
    });
  });

  it('G2: expired holds automatically release seats back into available inventory', async () => {
    const event = await createTestEvent('Expiry Release', 4);

    const holdRes = await request(app)
      .post('/api/holds')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ eventId: event.id, seatCount: 4 });
    expect(holdRes.status).toBe(201);
    const holdId = holdRes.body.hold.id;

    // Backdate expires_at in PostgreSQL to simulate TTL lapse
    await pool.query(
      `UPDATE holds SET expires_at = NOW() - INTERVAL '5 seconds' WHERE id = $1`,
      [holdId]
    );

    // Immediately stops counting on event availability read
    const eventAfterExpiry = await request(app).get(`/api/events/${event.id}`);
    expect(eventAfterExpiry.body.event).toMatchObject({
      capacity: 4,
      heldSeats: 0,
      confirmedSeats: 0,
      availableSeats: 4,
    });

    // User B can immediately claim all 4 seats
    const claimRes = await request(app)
      .post('/api/holds')
      .set('Authorization', `Bearer ${userBToken}`)
      .send({ eventId: event.id, seatCount: 4 });
    expect(claimRes.status).toBe(201);

    // Sweeper / DB status transitions expired hold to 'expired'
    await expireStaleHolds();
    const expiredHoldRes = await request(app)
      .get(`/api/holds/${holdId}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(expiredHoldRes.status).toBe(200);
    expect(expiredHoldRes.body.hold.status).toBe('expired');
  });

  it('G4: prevents users from viewing or cancelling another user’s hold', async () => {
    const event = await createTestEvent('Hold Ownership', 5);

    const holdRes = await request(app)
      .post('/api/holds')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ eventId: event.id, seatCount: 2 });
    const holdId = holdRes.body.hold.id;

    const getOther = await request(app)
      .get(`/api/holds/${holdId}`)
      .set('Authorization', `Bearer ${userBToken}`);
    expect(getOther.status).toBe(403);

    const delOther = await request(app)
      .delete(`/api/holds/${holdId}`)
      .set('Authorization', `Bearer ${userBToken}`);
    expect(delOther.status).toBe(403);

    // Owner cancels cleanly and seats return to inventory
    const delOwner = await request(app)
      .delete(`/api/holds/${holdId}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(delOwner.status).toBe(200);
    expect(delOwner.body.hold.status).toBe('cancelled');

    const eventRes = await request(app).get(`/api/events/${event.id}`);
    expect(eventRes.body.event.availableSeats).toBe(5);
  });
});
