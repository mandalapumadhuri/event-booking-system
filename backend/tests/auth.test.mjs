import { describe, it, expect, afterAll } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const request = require('supertest');
const app = require('../src/app');
const { pool } = require('../src/db/pool');

const runId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
const createdEmails = [];

function testEmail(label) {
  const email = `test_${label}_${runId}@example.com`;
  createdEmails.push(email);
  return email;
}

afterAll(async () => {
  if (createdEmails.length > 0) {
    await pool.query('DELETE FROM users WHERE email = ANY($1::varchar[])', [createdEmails]);
  }
  await pool.end();
});

describe('Phase 2: Health & Authentication API', () => {
  it('GET /api/health returns database connected status', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', database: 'connected' });
  });

  it('POST /api/auth/register creates a standard user with hashed password', async () => {
    const email = testEmail('user');
    const res = await request(app).post('/api/auth/register').send({
      name: 'Alice Attendee',
      email,
      password: 'SecurePassword123',
    });

    expect(res.status).toBe(201);
    expect(res.body.token).toBeTruthy();
    expect(res.body.user).toMatchObject({
      name: 'Alice Attendee',
      email,
      role: 'user',
    });
    expect(res.body.user.password_hash).toBeUndefined();
    expect(res.headers['set-cookie']).toBeDefined();

    const dbRow = await pool.query('SELECT password_hash FROM users WHERE email = $1', [email]);
    expect(dbRow.rows).toHaveLength(1);
    expect(dbRow.rows[0].password_hash).not.toBe('SecurePassword123');
    expect(dbRow.rows[0].password_hash.startsWith('$2')).toBe(true);
  });

  it('POST /api/auth/register creates an organiser account and rejects invalid roles', async () => {
    const email = testEmail('organiser');
    const okRes = await request(app).post('/api/auth/register').send({
      name: 'Bob Organiser',
      email,
      password: 'SecurePassword123',
      role: 'organiser',
    });

    expect(okRes.status).toBe(201);
    expect(okRes.body.user.role).toBe('organiser');

    const badRes = await request(app).post('/api/auth/register').send({
      name: 'Mallory Admin',
      email: testEmail('badrole'),
      password: 'SecurePassword123',
      role: 'superadmin',
    });
    expect(badRes.status).toBe(400);
  });

  it('POST /api/auth/register rejects duplicate email with 409', async () => {
    const email = testEmail('dup');
    const first = await request(app).post('/api/auth/register').send({
      name: 'First User',
      email,
      password: 'SecurePassword123',
    });
    expect(first.status).toBe(201);

    const second = await request(app).post('/api/auth/register').send({
      name: 'Second User',
      email: email.toUpperCase(),
      password: 'SecurePassword123',
    });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('EMAIL_EXISTS');
  });

  it('POST /api/auth/login authenticates valid credentials and rejects wrong password', async () => {
    const email = testEmail('login');
    await request(app).post('/api/auth/register').send({
      name: 'Charlie Login',
      email,
      password: 'CorrectPassword123',
    });

    const badRes = await request(app).post('/api/auth/login').send({
      email,
      password: 'WrongPassword123',
    });
    expect(badRes.status).toBe(401);

    const okRes = await request(app).post('/api/auth/login').send({
      email,
      password: 'CorrectPassword123',
    });
    expect(okRes.status).toBe(200);
    expect(okRes.body.token).toBeTruthy();
    expect(okRes.body.user.email).toBe(email);
  });

  it('GET /api/auth/me requires valid auth and returns current user', async () => {
    const unauthRes = await request(app).get('/api/auth/me');
    expect(unauthRes.status).toBe(401);

    const badTokenRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer invalid.jwt.token');
    expect(badTokenRes.status).toBe(401);

    const email = testEmail('me');
    const regRes = await request(app).post('/api/auth/register').send({
      name: 'Dana Me',
      email,
      password: 'SecurePassword123',
    });

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${regRes.body.token}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.email).toBe(email);

    // Also works with auth_token cookie
    const cookieHeader = regRes.headers['set-cookie'];
    const meCookieRes = await request(app)
      .get('/api/auth/me')
      .set('Cookie', cookieHeader);
    expect(meCookieRes.status).toBe(200);
    expect(meCookieRes.body.user.email).toBe(email);
  });

  it('POST /api/auth/logout clears auth_token cookie and immediately revokes Bearer JWT', async () => {
    const anonRes = await request(app).post('/api/auth/logout');
    expect(anonRes.status).toBe(200);
    expect(anonRes.headers['set-cookie'][0]).toContain('auth_token=;');

    const email = testEmail('logout_revoke');
    const regRes = await request(app).post('/api/auth/register').send({
      name: 'Revoke Tester',
      email,
      password: 'SecurePassword123',
    });
    const token = regRes.body.token;

    const beforeLogout = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(beforeLogout.status).toBe(200);

    const res = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.headers['set-cookie'][0]).toContain('auth_token=;');

    const afterLogoutMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(afterLogoutMe.status).toBe(401);
    expect(afterLogoutMe.body.error.code).toBe('TOKEN_REVOKED');

    const afterLogoutHold = await request(app)
      .post('/api/holds')
      .set('Authorization', `Bearer ${token}`)
      .send({ eventId: 1, seatCount: 1 });
    expect(afterLogoutHold.status).toBe(401);
    expect(afterLogoutHold.body.error.code).toBe('TOKEN_REVOKED');
  });
});
