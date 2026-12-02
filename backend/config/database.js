const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { Pool } = require('pg');

let pool;

function databaseConfigError(message, cause) {
  const error = new Error(message, cause ? { cause } : undefined);
  error.code = 'DATABASE_URL_INVALID';
  error.status = 503;
  return error;
}

function parseDatabaseUrl(connectionString) {
  let parsed;
  try {
    parsed = new URL(connectionString);
  } catch (cause) {
    throw databaseConfigError(
      'DATABASE_URL must be a valid PostgreSQL connection URL. Check its scheme, hostname, port, and percent encoding.',
      cause
    );
  }

  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw databaseConfigError('DATABASE_URL must use the postgres:// or postgresql:// scheme.');
  }
  if (!parsed.hostname) {
    throw databaseConfigError('DATABASE_URL must include a PostgreSQL hostname.');
  }
  if (!parsed.pathname || parsed.pathname === '/') {
    throw databaseConfigError('DATABASE_URL must include a PostgreSQL database name in its path.');
  }
  if (!parsed.username || !parsed.password) {
    throw databaseConfigError('DATABASE_URL must include the PostgreSQL username and password supplied by your database provider.');
  }

  // URL credentials must percent-encode reserved characters (for example, @ as %40).
  // pg-connection-string decodes them when Pool receives the original URL below.
  try {
    decodeURIComponent(parsed.username);
    decodeURIComponent(parsed.password);
    decodeURIComponent(parsed.pathname);
  } catch (cause) {
    throw databaseConfigError(
      'DATABASE_URL contains invalid percent encoding. Percent-encode reserved characters in credentials.',
      cause
    );
  }

  return parsed;
}

function describeConnectionError(error) {
  const code = error && error.code;
  const original = error && error.message ? error.message : String(error || 'Unknown database error');
  const codeSuffix = code ? ` (${code})` : '';

  if (code === 'DATABASE_NOT_CONFIGURED') return original;
  if (code === 'DATABASE_URL_INVALID' || code === 'DATABASE_SSL_CERT_MISSING' || code === 'DATABASE_SSL_CONFIG_INVALID') {
    const parserDetail = error.cause && error.cause.message ? ` Original error: ${error.cause.message}` : '';
    return `${original}${parserDetail}`;
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
    return `PostgreSQL DNS resolution failed${codeSuffix}: ${original}`;
  }
  if (code === '28P01' || code === '28000') {
    return `PostgreSQL authentication failed${codeSuffix}: ${original}`;
  }
  if (code === 'ETIMEDOUT' || code === 'CONNECT_TIMEOUT' || /timed? ?out|timeout/i.test(original)) {
    return `PostgreSQL connection timed out${codeSuffix}: ${original}`;
  }
  if (['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', '57P03', '08001', '08006'].includes(code)) {
    return `PostgreSQL server is unavailable${codeSuffix}: ${original}`;
  }
  if (code === '3D000') return `PostgreSQL database does not exist${codeSuffix}: ${original}`;
  if (['SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'CERT_HAS_EXPIRED', 'ERR_TLS_CERT_ALTNAME_INVALID'].includes(code)) {
    return `PostgreSQL TLS certificate validation failed${codeSuffix}: ${original} Configure the provider's trusted root certificate with PGSSL_CA_CERT.`;
  }
  return `PostgreSQL connection failed${codeSuffix}: ${original}`;
}

function getPool() {
  if (pool) return pool;
  const connectionString = (process.env.DATABASE_URL || '').trim();
  if (!connectionString) {
    const error = new Error('PostgreSQL is not configured. Set DATABASE_URL in backend/.env or the process environment.');
    error.code = 'DATABASE_NOT_CONFIGURED';
    error.status = 503;
    throw error;
  }

  parseDatabaseUrl(connectionString);

  const sslMode = (process.env.PGSSLMODE || '').toLowerCase();
  if (!['', 'disable', 'require', 'verify-full'].includes(sslMode)) {
    const error = new Error('PGSSLMODE must be blank, disable, require, or verify-full.');
    error.code = 'DATABASE_SSL_CONFIG_INVALID';
    error.status = 503;
    throw error;
  }
  if (process.env.NODE_ENV === 'production' && sslMode === 'disable') {
    const error = new Error('PGSSLMODE=disable is not allowed in production.');
    error.code = 'DATABASE_SSL_CONFIG_INVALID';
    error.status = 503;
    throw error;
  }
  if (process.env.NODE_ENV === 'production' && process.env.PGSSL_REJECT_UNAUTHORIZED === 'false') {
    const error = new Error('PGSSL_REJECT_UNAUTHORIZED=false is not allowed in production. Configure the provider CA instead.');
    error.code = 'DATABASE_SSL_CONFIG_INVALID';
    error.status = 503;
    throw error;
  }
  const sslCaSetting = (process.env.PGSSL_CA_CERT || '').trim();
  const sslCaPath = sslCaSetting
    ? path.resolve(path.join(__dirname, '..'), sslCaSetting)
    : '';
  let sslCa;
  if (sslCaPath) {
    try {
      sslCa = fs.readFileSync(sslCaPath, 'utf8');
    } catch (cause) {
      const error = new Error(`Could not read the PostgreSQL CA certificate configured by PGSSL_CA_CERT (${cause.code || cause.name}).`, { cause });
      error.code = 'DATABASE_SSL_CERT_MISSING';
      error.status = 503;
      throw error;
    }
  }
  const ssl = sslMode === 'disable'
    ? false
    : (process.env.NODE_ENV === 'production' || ['require', 'verify-full'].includes(sslMode)
      ? {
          rejectUnauthorized: process.env.PGSSL_REJECT_UNAUTHORIZED !== 'false',
          ...(sslCa ? { ca: sslCa } : {})
        }
      : undefined);

  pool = new Pool({
    connectionString,
    ssl,
    max: Number.parseInt(process.env.DB_POOL_MAX, 10) || 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    application_name: 'habit-tracker-api'
  });
  pool.on('error', error => {
    console.error('Unexpected idle PostgreSQL client error:', describeConnectionError(error));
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
      console.error('PostgreSQL transaction rollback failed:', describeConnectionError(rollbackError));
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

module.exports = { getPool, query, withTransaction, verifyConnection, closePool, parseDatabaseUrl, describeConnectionError };
