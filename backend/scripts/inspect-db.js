const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
const { Pool } = require('pg');

const pool = new Pool({
  host: process.env.PGHOST || 'localhost',
  port: Number(process.env.PGPORT || 5432),
  database: process.env.PGDATABASE || 'event_booking_db',
  user: process.env.PGUSER || 'postgres',
  password: process.env.PGPASSWORD,
});

async function inspectDatabase() {
  const client = await pool.connect();
  try {
    console.log(`Connected to database: ${process.env.PGDATABASE} on ${process.env.PGHOST}:${process.env.PGPORT}\n`);

    const tablesRes = await client.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name;
    `);
    console.log('=== TABLES ===');
    console.table(tablesRes.rows);

    const colsRes = await client.query(`
      SELECT table_name, ordinal_position, column_name, data_type, udt_name, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_schema = 'public'
      ORDER BY table_name, ordinal_position;
    `);
    console.log('\n=== COLUMNS ===');
    console.table(colsRes.rows);

    const constraintsRes = await client.query(`
      SELECT
        tc.table_name,
        tc.constraint_name,
        tc.constraint_type,
        pg_get_constraintdef(c.oid) AS definition
      FROM information_schema.table_constraints tc
      JOIN pg_constraint c ON c.conname = tc.constraint_name
      JOIN pg_namespace n ON n.oid = c.connamespace AND n.nspname = tc.table_schema
      WHERE tc.table_schema = 'public'
      ORDER BY tc.table_name, tc.constraint_type, tc.constraint_name;
    `);
    console.log('\n=== CONSTRAINTS ===');
    console.table(constraintsRes.rows);

    const indexesRes = await client.query(`
      SELECT tablename, indexname, indexdef
      FROM pg_indexes
      WHERE schemaname = 'public'
      ORDER BY tablename, indexname;
    `);
    console.log('\n=== INDEXES ===');
    console.table(indexesRes.rows);

    const triggersRes = await client.query(`
      SELECT event_object_table AS table_name, trigger_name, action_timing, event_manipulation, action_statement
      FROM information_schema.triggers
      WHERE trigger_schema = 'public'
      ORDER BY event_object_table, trigger_name;
    `);
    if (triggersRes.rows.length > 0) {
      console.log('\n=== TRIGGERS ===');
      console.table(triggersRes.rows);
    }

    console.log('\n=== ROW COUNTS ===');
    for (const row of tablesRes.rows) {
      const countRes = await client.query(`SELECT COUNT(*)::int AS count FROM "${row.table_name}"`);
      console.log(`${row.table_name}: ${countRes.rows[0].count} rows`);
    }
  } finally {
    client.release();
    await pool.end();
  }
}

inspectDatabase().catch((err) => {
  console.error('Database inspection failed:', err.message);
  process.exit(1);
});
