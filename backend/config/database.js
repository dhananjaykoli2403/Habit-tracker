const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { Pool } = require('pg');

let pool;

function getPool() {
  if (pool) return pool;
  if (!process.env.DATABASE_URL) {
    const error = new Error('PostgreSQL is not configured. Set DATABASE_URL before starting the backend.');
    error.code = 'DATABASE_NOT_CONFIGURED';
    error.status = 503;
    throw error;
  }

  const sslMode = (process.env.PGSSLMODE || '').toLowerCase();
  const ssl = sslMode === 'disable'
    ? false
    : (process.env.NODE_ENV === 'production' || sslMode === 'require'
      ? { rejectUnauthorized: process.env.PGSSL_REJECT_UNAUTHORIZED === 'true' }
      : undefined);

  pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl,
    max: Number.parseInt(process.env.DB_POOL_MAX, 10) || 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    application_name: 'habit-tracker-api'
  });
  pool.on('error', error => {
    console.error('Unexpected idle PostgreSQL client error:', error.code || error.name);
  });
  return pool;
}

async function query(text, params) {
  return getPool().query(text, params);
}

async function withTransaction(callback) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (rollbackError) {
      console.error('PostgreSQL transaction rollback failed:', rollbackError.code || rollbackError.name);
    }
    throw error;
  } finally {
    client.release();
  }
}

async function verifyConnection() {
  const result = await query('SELECT 1 AS connected');
  return result.rows[0].connected === 1;
}

async function closePool() {
  if (!pool) return;
  const currentPool = pool;
  pool = undefined;
  await currentPool.end();
}

module.exports = { getPool, query, withTransaction, verifyConnection, closePool };
