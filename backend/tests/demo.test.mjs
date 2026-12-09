import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createRequire } from 'node:module';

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
    name: `Demo Tester ${label}`,
    email: `demo_${label}_${runId}@example.com`,
    password: 'SecurePassword123',
    role,
  });
  createdUserIds.push(res.body.user.id);
  return res.body;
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

describe('Interactive Demo Endpoints (G2 & G4 helpers)', () => {
  it('POST /api/demo/short-hold enforces authentication and creates a short-TTL hold with FOR UPDATE', async () => {
    const unauth = await request(app).post('/api/demo/short-hold').send({ eventId: 1 });
    expect(unauth.status).toBe(401);

    const evRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${organiserToken}`)
      .send({
        name: `Short Hold Event ${runId}`,
        capacity: 5,
        category: 'Workshop',
      });
    const event = evRes.body.event;
    createdEventIds.push(event.id);

    const holdRes = await request(app)
      .post('/api/demo/short-hold')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ eventId: event.id, seatCount: 2, ttlSeconds: 10 });

    expect(holdRes.status).toBe(201);
    expect(holdRes.body.hold.seatCount).toBe(2);
    expect(holdRes.body.hold.status).toBe('active');
    const ttlMs = new Date(holdRes.body.hold.expiresAt).getTime() - Date.now();
    expect(ttlMs).toBeGreaterThan(0);
    expect(ttlMs).toBeLessThanOrEqual(15_000);

    const tooMany = await request(app)
      .post('/api/demo/short-hold')
      .set('Authorization', `Bearer ${userBToken}`)
      .send({ eventId: event.id, seatCount: 4, ttlSeconds: 10 });
    expect(tooMany.status).toBe(409);
    expect(tooMany.body.error.code).toBe('INSUFFICIENT_SEATS');
  });

  it('POST /api/demo/ownership-target returns foreign hold & booking that fail with 403 FORBIDDEN', async () => {
    const evRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${organiserToken}`)
      .send({
        name: `Ownership Target Event ${runId}`,
        capacity: 5,
        category: 'General',
      });
    const event = evRes.body.event;
    createdEventIds.push(event.id);

    const holdB = await request(app)
      .post('/api/holds')
      .set('Authorization', `Bearer ${userBToken}`)
      .send({ eventId: event.id, seatCount: 1 });
    await request(app)
      .post('/api/bookings/confirm')
      .set('Authorization', `Bearer ${userBToken}`)
      .send({ holdId: holdB.body.hold.id, idempotencyKey: `demo-test-${runId}` });

    const targetRes = await request(app)
      .post('/api/demo/ownership-target')
      .set('Authorization', `Bearer ${userAToken}`);

    expect(targetRes.status).toBe(200);
    const { targetHold, targetBooking } = targetRes.body;
    expect(targetHold?.id).toBeTruthy();
    expect(targetBooking?.id).toBeTruthy();

    const readForeignHold = await request(app)
      .get(`/api/holds/${targetHold.id}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(readForeignHold.status).toBe(403);
    expect(readForeignHold.body.error.code).toBe('FORBIDDEN');

    const cancelForeignBooking = await request(app)
      .delete(`/api/bookings/${targetBooking.id}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(cancelForeignBooking.status).toBe(403);
    expect(cancelForeignBooking.body.error.code).toBe('FORBIDDEN');

    // Ensure userAId is not owner
    expect(targetHold.ownerLabel).not.toContain(`User #${userAId})`);
  });
});
