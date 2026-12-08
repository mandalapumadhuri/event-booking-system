const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { frontendUrl } = require('./config/env');
const { pool } = require('./db/pool');
const authRoutes = require('./routes/auth.routes');
const eventsRoutes = require('./routes/events.routes');
const holdsRoutes = require('./routes/holds.routes');
const { notFoundHandler, errorHandler } = require('./utils/errors');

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

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
