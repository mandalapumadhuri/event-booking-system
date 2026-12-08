
const dotenv = require('dotenv');
const path = require('path');

// Load local .env file for development.
// Render environment variables are loaded automatically.
dotenv.config({
  path: path.resolve(__dirname, '../../../.env'),
});

const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';

const databaseUrl = process.env.DATABASE_URL;

if (isProduction && !databaseUrl) {
  console.error('FATAL: DATABASE_URL environment variable is required.');
  process.exit(1);
}

if (isProduction && !process.env.JWT_SECRET) {
  console.error('FATAL: JWT_SECRET environment variable is required.');
  process.exit(1);
}

const dbConfig = databaseUrl
  ? {
      connectionString: databaseUrl,
      ssl: process.env.PGSSL === 'false'
        ? false
        : isProduction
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
