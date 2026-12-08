const path = require('path');
const dotenv = require('dotenv');

const envPath = path.resolve(__dirname, '../../.env');
dotenv.config({ path: envPath });

const { Pool } = require('pg');

const dbConfig = process.env.DATABASE_URL
  ? { connectionString: process.env.DATABASE_URL }
  : {
      host: process.env.PGHOST || 'localhost',
      port: Number(process.env.PGPORT) || 5432,
      database: process.env.PGDATABASE || 'event_booking_db',
      user: process.env.PGUSER || 'postgres',
      password: process.env.PGPASSWORD,
    };

const pool = new Pool(dbConfig);

function quoteIdent(identifier) {
  return `"${String(identifier).replace(/"/g, '""')}"`;
}

async function inspectDatabase() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN READ ONLY');

    const targetLabel = process.env.DATABASE_URL
      ? 'DATABASE_URL'
      : `${dbConfig.database} on ${dbConfig.host}:${dbConfig.port}`;
    console.log(`Connected (read-only) to database: ${targetLabel}\n`);

    const tablesRes = await client.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name;
    `);
    console.log('=== TABLES ===');
    if (tablesRes.rows.length > 0) {
      console.table(tablesRes.rows);
    } else {
      console.log('(none)');
    }

    const colsRes = await client.query(`
      SELECT
        c.table_name,
        c.ordinal_position,
        c.column_name,
        c.data_type,
        c.udt_name,
        c.is_nullable,
        c.column_default
      FROM information_schema.columns c
      JOIN information_schema.tables t
        ON t.table_schema = c.table_schema
       AND t.table_name = c.table_name
       AND t.table_type = 'BASE TABLE'
      WHERE c.table_schema = 'public'
      ORDER BY c.table_name, c.ordinal_position;
    `);
    console.log('\n=== COLUMNS ===');
    if (colsRes.rows.length > 0) {
      console.table(colsRes.rows);
    } else {
      console.log('(none)');
    }

    const constraintsRes = await client.query(`
      SELECT
        tc.table_name,
        tc.constraint_name,
        tc.constraint_type,
        pg_get_constraintdef(c.oid) AS definition
      FROM information_schema.table_constraints tc
      JOIN pg_namespace n
        ON n.nspname = tc.table_schema
      JOIN pg_class rel
        ON rel.relnamespace = n.oid
       AND rel.relname = tc.table_name
      JOIN pg_constraint c
        ON c.connamespace = n.oid
       AND c.conrelid = rel.oid
       AND c.conname = tc.constraint_name
      WHERE tc.table_schema = 'public'
      ORDER BY tc.table_name, tc.constraint_type, tc.constraint_name;
    `);
    console.log('\n=== CONSTRAINTS ===');
    if (constraintsRes.rows.length > 0) {
      console.table(constraintsRes.rows);
    } else {
      console.log('(none)');
    }

    const indexesRes = await client.query(`
      SELECT tablename, indexname, indexdef
      FROM pg_indexes
      WHERE schemaname = 'public'
      ORDER BY tablename, indexname;
    `);
    console.log('\n=== INDEXES ===');
    if (indexesRes.rows.length > 0) {
      console.table(indexesRes.rows);
    } else {
      console.log('(none)');
    }

    const triggersRes = await client.query(`
      SELECT
        event_object_table AS table_name,
        trigger_name,
        action_timing,
        event_manipulation,
        action_statement
      FROM information_schema.triggers
      WHERE trigger_schema = 'public'
      ORDER BY event_object_table, trigger_name, event_manipulation;
    `);
    console.log('\n=== TRIGGERS ===');
    if (triggersRes.rows.length > 0) {
      console.table(triggersRes.rows);
    } else {
      console.log('(none)');
    }

    console.log('\n=== ROW COUNTS ===');
    if (tablesRes.rows.length === 0) {
      console.log('(no tables)');
    } else {
      for (const row of tablesRes.rows) {
        const safeTable = quoteIdent(row.table_name);
        const countRes = await client.query(`SELECT COUNT(*)::int AS count FROM "public".${safeTable}`);
        console.log(`${row.table_name}: ${countRes.rows[0].count} rows`);
      }
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

inspectDatabase().catch((err) => {
  const details = err.message || (err.errors ? err.errors.map((e) => e.message).join('; ') : String(err));
  console.error('Database inspection failed:', details);
  process.exit(1);
});
