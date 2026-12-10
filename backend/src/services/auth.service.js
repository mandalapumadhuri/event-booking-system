const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { pool } = require('../db/pool');
const { jwtSecret, jwtExpiresIn } = require('../config/env');
const { AppError } = require('../utils/errors');

const ALLOWED_ROLES = new Set(['user', 'organiser']);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sanitizeUser(row) {
  return {
    id: String(row.id),
    name: row.name,
    email: row.email,
    role: row.role || 'user',
    createdAt: row.created_at,
  };
}

function signAuthToken(user) {
  if (!jwtSecret) {
    throw new AppError(500, 'CONFIG_ERROR', 'JWT_SECRET is not configured');
  }
  return jwt.sign(
    {
      sub: String(user.id),
      role: user.role,
      jti: crypto.randomUUID(),
    },
    jwtSecret,
    { expiresIn: jwtExpiresIn }
  );
}

async function revokeToken(token) {
  if (!token || !jwtSecret) return;
  let payload;
  try {
    payload = jwt.verify(token, jwtSecret);
  } catch {
    return;
  }
  if (!payload?.jti) return;

  const expiresAt = payload.exp
    ? new Date(payload.exp * 1000).toISOString()
    : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  await pool.query(
    `INSERT INTO revoked_tokens (jti, user_id, expires_at)
     VALUES ($1, $2, $3)
     ON CONFLICT (jti) DO NOTHING`,
    [String(payload.jti), payload.sub || null, expiresAt]
  );
}

async function registerUser({ name, email, password, role = 'user' }) {
  const cleanName = typeof name === 'string' ? name.trim() : '';
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const cleanRole = typeof role === 'string' ? role.trim().toLowerCase() : 'user';

  if (cleanName.length < 2 || cleanName.length > 100) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Name must be between 2 and 100 characters');
  }
  if (!EMAIL_REGEX.test(cleanEmail) || cleanEmail.length > 255) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Please provide a valid email address');
  }
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Password must be between 8 and 128 characters');
  }
  if (!ALLOWED_ROLES.has(cleanRole)) {
    throw new AppError(400, 'VALIDATION_ERROR', "Role must be either 'user' or 'organiser'");
  }

  const passwordHash = await bcrypt.hash(password, 12);

  try {
    const result = await pool.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, email, role, created_at`,
      [cleanName, cleanEmail, passwordHash, cleanRole]
    );
    const user = sanitizeUser(result.rows[0]);
    const token = signAuthToken(user);
    return { user, token };
  } catch (err) {
    if (err.code === '23505') {
      throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists');
    }
    throw err;
  }
}

async function loginUser({ email, password }) {
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!cleanEmail || typeof password !== 'string' || !password) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Email and password are required');
  }

  const result = await pool.query(
    `SELECT id, name, email, password_hash, role, created_at
     FROM users
     WHERE email = $1`,
    [cleanEmail]
  );

  if (result.rows.length === 0) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  const row = result.rows[0];
  const isValid = await bcrypt.compare(password, row.password_hash);
  if (!isValid) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  const user = sanitizeUser(row);
  const token = signAuthToken(user);
  return { user, token };
}

module.exports = {
  registerUser,
  loginUser,
  revokeToken,
  sanitizeUser,
};
