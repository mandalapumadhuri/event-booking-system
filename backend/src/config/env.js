const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const nodeEnv = process.env.NODE_ENV || 'development';

const dbConfig = process.env.DATABASE_URL
  ? {
      connectionString: process.env.DATABASE_URL,
      ssl:
        process.env.PGSSL === 'false'
          ? false
          : nodeEnv === 'production'
          ? { rejectUnauthorized: false }
          : false,
    }
  : {
      host: process.env.PGHOST || 'localhost',
      port: Number(process.env.PGPORT) || 5432,
      database: process.env.PGDATABASE || 'event_booking_db',
      user: process.env.PGUSER || 'postgres',
      password: process.env.PGPASSWORD,
    };

module.exports = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv,
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  dbConfig,
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  holdTtlSeconds: Number(process.env.HOLD_TTL_SECONDS) || 600,
  holdSweepIntervalMs: Number(process.env.HOLD_SWEEP_INTERVAL_MS) || 15000,
};
