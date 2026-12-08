const app = require('./app');
const { port, jwtSecret } = require('./config/env');
const { pool } = require('./db/pool');
const { startHoldSweeper } = require('./services/holds.service');

if (!jwtSecret) {
  console.error('FATAL: JWT_SECRET environment variable is required.');
  process.exit(1);
}

const sweeperTimer = startHoldSweeper();

const server = app.listen(port, () => {
  console.log(`Server listening on http://localhost:${port}`);
});

async function shutdown(signal) {
  console.log(`\nReceived ${signal}. Shutting down gracefully...`);
  clearInterval(sweeperTimer);
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
