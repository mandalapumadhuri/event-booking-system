const express = require('express');
const { nodeEnv } = require('../config/env');
const { authenticate, extractToken } = require('../middleware/auth');
const { registerUser, loginUser, revokeToken } = require('../services/auth.service');
const { asyncHandler } = require('../utils/errors');

const router = express.Router();

function getCookieOptions() {
  return {
    httpOnly: true,
    sameSite: nodeEnv === 'production' ? 'none' : 'lax',
    secure: nodeEnv === 'production',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  };
}

router.post(
  '/register',
  asyncHandler(async (req, res) => {
    const { name, email, password, role } = req.body || {};
    const { user, token } = await registerUser({ name, email, password, role });
    res.cookie('auth_token', token, getCookieOptions());
    res.status(201).json({ user, token });
  })
);

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const { email, password } = req.body || {};
    const { user, token } = await loginUser({ email, password });
    res.cookie('auth_token', token, getCookieOptions());
    res.status(200).json({ user, token });
  })
);

router.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const token = extractToken(req);
    if (token) {
      await revokeToken(token);
    }
    res.clearCookie('auth_token', {
      httpOnly: true,
      sameSite: nodeEnv === 'production' ? 'none' : 'lax',
      secure: nodeEnv === 'production',
      path: '/',
    });
    res.status(200).json({ message: 'Logged out successfully' });
  })
);

router.get('/me', authenticate, (req, res) => {
  res.status(200).json({ user: req.user });
});

module.exports = router;
