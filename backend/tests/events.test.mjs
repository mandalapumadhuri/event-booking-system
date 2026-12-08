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
let attendeeToken;
let organiserId;

beforeAll(async () => {
  const orgRes = await request(app).post('/api/auth/register').send({
    name: 'Event Organiser',
    email: `org_${runId}@example.com`,
    password: 'SecurePassword123',
    role: 'organiser',
  });
  organiserToken = orgRes.body.token;
  organiserId = orgRes.body.user.id;
  createdUserIds.push(organiserId);

  const userRes = await request(app).post('/api/auth/register').send({
    name: 'Regular Attendee',
    email: `user_${runId}@example.com`,
    password: 'SecurePassword123',
    role: 'user',
  });
  attendeeToken = userRes.body.token;
  createdUserIds.push(userRes.body.user.id);
});

afterAll(async () => {
  if (createdEventIds.length > 0) {
    await pool.query('DELETE FROM events WHERE id = ANY($1::bigint[])', [createdEventIds]);
  }
  if (createdUserIds.length > 0) {
    await pool.query('DELETE FROM users WHERE id = ANY($1::bigint[])', [createdUserIds]);
  }
  await pool.end();
});

describe('Phase 3: Events & Live Availability API', () => {
  it('POST /api/events rejects unauthenticated and non-organiser users', async () => {
    const unauth = await request(app).post('/api/events').send({
      name: 'Unauthorized Concert',
      capacity: 50,
    });
    expect(unauth.status).toBe(401);

    const forbidden = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${attendeeToken}`)
      .send({
        name: 'Attendee Concert',
        capacity: 50,
      });
    expect(forbidden.status).toBe(403);
  });

  it('POST /api/events validates capacity and event fields', async () => {
    const zeroCap = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${organiserToken}`)
      .send({ name: 'Zero Cap Event', capacity: 0 });
    expect(zeroCap.status).toBe(400);

    const negativeCap = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${organiserToken}`)
      .send({ name: 'Negative Cap Event', capacity: -5 });
    expect(negativeCap.status).toBe(400);

    const floatCap = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${organiserToken}`)
      .send({ name: 'Float Cap Event', capacity: 12.5 });
    expect(floatCap.status).toBe(400);

    const badDate = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${organiserToken}`)
      .send({ name: 'Bad Date Event', capacity: 10, eventDate: 'not-a-date' });
    expect(badDate.status).toBe(400);
  });

  it('POST /api/events creates an event and GET /api/events + GET /api/events/:id return live availability', async () => {
    const createRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${organiserToken}`)
      .send({
        name: `Node.js Workshop ${runId}`,
        description: 'Deep dive into PostgreSQL transactions and concurrency.',
        eventDate: '2026-12-20T18:00:00.000Z',
        location: 'Hyderabad Tech Hub',
        category: 'Workshop',
        capacity: 25,
      });

    expect(createRes.status).toBe(201);
    const created = createRes.body.event;
    createdEventIds.push(created.id);

    expect(created).toMatchObject({
      organiserId,
      name: `Node.js Workshop ${runId}`,
      location: 'Hyderabad Tech Hub',
      category: 'Workshop',
      capacity: 25,
      heldSeats: 0,
      confirmedSeats: 0,
      availableSeats: 25,
    });

    const listRes = await request(app).get(`/api/events?search=${encodeURIComponent(runId)}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.events).toHaveLength(1);
    expect(listRes.body.events[0].id).toBe(created.id);

    const detailRes = await request(app).get(`/api/events/${created.id}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.event.availableSeats).toBe(25);

    const mineRes = await request(app)
      .get('/api/events/mine')
      .set('Authorization', `Bearer ${organiserToken}`);
    expect(mineRes.status).toBe(200);
    expect(mineRes.body.events.some((e) => e.id === created.id)).toBe(true);
  });

  it('GET /api/events/:id returns 400 for invalid id and 404 for missing event', async () => {
    const badId = await request(app).get('/api/events/notanid');
    expect(badId.status).toBe(400);

    const missing = await request(app).get('/api/events/999999999');
    expect(missing.status).toBe(404);
  });
});
