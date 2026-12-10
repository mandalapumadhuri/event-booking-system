const jwt = require('jsonwebtoken');
const { pool } = require('../db/pool');
const { jwtSecret } = require('../config/env');
const { AppError, asyncHandler } = require('../utils/errors');

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      cookies[key] = decodeURIComponent(val);
    }
  }
  return cookies;
}

function extractToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies.auth_token || null;
}

const authenticate = asyncHandler(async (req, _res, next) => {
  const token = extractToken(req);
  if (!token) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
  }

  if (!jwtSecret) {
    throw new AppError(500, 'CONFIG_ERROR', 'JWT_SECRET is not configured');
  }

  let payload;
  try {
    payload = jwt.verify(token, jwtSecret);
  } catch {
    throw new AppError(401, 'INVALID_TOKEN', 'Invalid or expired authentication token');
  }

  if (payload.jti) {
    const revokedRes = await pool.query(
      'SELECT 1 FROM revoked_tokens WHERE jti = $1',
      [String(payload.jti)]
    );
    if (revokedRes.rows.length > 0) {
      throw new AppError(401, 'TOKEN_REVOKED', 'Authentication token has been revoked');
    }
  }

  const userRes = await pool.query(
    'SELECT id, name, email, role, created_at FROM users WHERE id = $1',
    [payload.sub]
  );

  if (userRes.rows.length === 0) {
    throw new AppError(401, 'UNAUTHORIZED', 'Account no longer exists');
  }

  const row = userRes.rows[0];
  req.user = {
    id: String(row.id),
    name: row.name,
    email: row.email,
    role: row.role || 'user',
    createdAt: row.created_at,
  };

  next();
});

function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AppError(
          403,
          'FORBIDDEN',
          `Access denied: requires role ${allowedRoles.join(' or ')}`
        )
      );
    }
    return next();
  };
}

module.exports = {
  authenticate,
  requireRole,
  extractToken,
};
