const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { frontendUrl } = require('./config/env');
const { pool } = require('./db/pool');
const authRoutes = require('./routes/auth.routes');
const eventsRoutes = require('./routes/events.routes');
const holdsRoutes = require('./routes/holds.routes');
const bookingsRoutes = require('./routes/bookings.routes');
const { authenticate } = require('./middleware/auth');
const { getMyBookingsAndHolds } = require('./services/bookings.service');
const { notFoundHandler, errorHandler, asyncHandler } = require('./utils/errors');

const app = express();

app.use(helmet());
app.use(
  cors({
    origin: frontendUrl,
    credentials: true,
  })
);
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', async (_req, res, next) => {
  try {
    await pool.query('SELECT 1');
    res.status(200).json({ status: 'ok', database: 'connected' });
  } catch (err) {
    next(err);
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/events', eventsRoutes);
app.use('/api/holds', holdsRoutes);
app.use('/api/bookings', bookingsRoutes);
app.get(
  '/api/my-bookings',
  authenticate,
  asyncHandler(async (req, res) => {
    const result = await getMyBookingsAndHolds(req.user.id);
    res.status(200).json(result);
  })
);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
