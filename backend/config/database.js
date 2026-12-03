const path = require('path');
const fs = require('fs');
const tls = require('tls');
const ENV_FILE_PATH = path.resolve(__dirname, '..', '.env');
require('dotenv').config({ path: ENV_FILE_PATH });
const { Pool, Client } = require('pg');

const projectRoot = path.resolve(__dirname, '..', '..');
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
  if (parsed.hash) {
    throw databaseConfigError('DATABASE_URL must percent-encode # in credentials; URL fragments are not supported.');
  }
  if (parsed.searchParams.has('user') || parsed.searchParams.has('password')) {
    throw databaseConfigError('Put the PostgreSQL username and password in DATABASE_URL authority, not query parameters.');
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

function databaseSslConfigError(message) {
  const error = new Error(message);
  error.code = 'DATABASE_SSL_CONFIG_INVALID';
  error.status = 503;
  return error;
}

function getPoolConnectionString(parsedUrl) {
  const connectionUrl = new URL(parsedUrl.toString());
  const urlSslMode = (connectionUrl.searchParams.get('sslmode') || '').toLowerCase();
  if (urlSslMode && !['require', 'verify-full'].includes(urlSslMode)) {
    throw databaseSslConfigError('DATABASE_URL sslmode must be require or verify-full. PostgreSQL TLS verification cannot be disabled.');
  }

  // pg-connection-string can replace the supplied SSL object when these URL
  // parameters are present. Keep the CA and verification settings in one place.
  const conflictingSslOptions = ['sslrootcert', 'sslcert', 'sslkey'];
  if (conflictingSslOptions.some(option => connectionUrl.searchParams.has(option))) {
    throw databaseSslConfigError('Remove sslrootcert, sslcert, and sslkey from DATABASE_URL; configure the trusted root with PGSSL_CA_CERT.');
  }
  connectionUrl.searchParams.delete('sslmode');
  return connectionUrl.toString();
}

function describeConnectionError(error) {
  const code = error && error.code;
  const original = error && error.message ? error.message : String(error || 'Unknown database error');
  const codeSuffix = code ? ` (${code})` : '';

  if (code === 'DATABASE_NOT_CONFIGURED') return original;
  if (code === 'DATABASE_URL_INVALID' || code === 'DATABASE_SSL_CERT_MISSING' || code === 'DATABASE_SSL_CERT_INVALID' || code === 'DATABASE_SSL_CONFIG_INVALID') {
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
  if (['SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_GET_ISSUER_CERT', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'CERT_HAS_EXPIRED', 'ERR_TLS_CERT_ALTNAME_INVALID'].includes(code)) {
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

  const parsedUrl = parseDatabaseUrl(connectionString);
  const poolConnectionString = getPoolConnectionString(parsedUrl);

  const sslMode = (process.env.PGSSLMODE || '').trim().toLowerCase();
  if (!['', 'require', 'verify-full'].includes(sslMode)) {
    throw databaseSslConfigError('PGSSLMODE may be blank, require, or verify-full. PostgreSQL TLS verification cannot be disabled.');
  }
  if ((process.env.PGSSL_REJECT_UNAUTHORIZED || 'true').trim().toLowerCase() !== 'true') {
    throw databaseSslConfigError('PGSSL_REJECT_UNAUTHORIZED must be true. Configure the provider CA instead of disabling certificate verification.');
  }
  const sslCaSetting = (process.env.PGSSL_CA_CERT || '').trim();
  const sslCaPath = sslCaSetting
    ? path.resolve(projectRoot, sslCaSetting)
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
    try {
      tls.createSecureContext({ ca: sslCa });
    } catch (cause) {
      const error = new Error(`PGSSL_CA_CERT does not contain a valid PEM CA certificate (${cause.code || cause.name}).`, { cause });
      error.code = 'DATABASE_SSL_CERT_INVALID';
      error.status = 503;
      throw error;
    }
  }
  const ssl = {
    rejectUnauthorized: true,
    ...(sslCa ? { ca: sslCa } : {})
  };

  pool = new Pool({
    connectionString: poolConnectionString,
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

function getConnectionDiagnostics({ databaseUrlSource = 'unknown' } = {}) {
  const parsedUrl = parseDatabaseUrl((process.env.DATABASE_URL || '').trim());
  const currentPool = getPool();
  const diagnosticClient = new Client(currentPool.options);
  const parameters = diagnosticClient.connectionParameters;
  const decodedUsername = decodeURIComponent(parsedUrl.username);
  const decodedPassword = decodeURIComponent(parsedUrl.password);

  // Return only non-secret connection metadata. In particular, never include
  // the password or the connection string in startup logs.
  return {
    host: parameters.host,
    username: parameters.user,
    database: parameters.database,
    port: parameters.port,
    databaseUrlSource,
    usernameSource: 'DATABASE_URL authority',
    passwordSource: 'DATABASE_URL authority',
    pgUsernameMatchesUrl: parameters.user === decodedUsername,
    passwordPresent: Boolean(parameters.password),
    passwordPercentEncodingValid: true,
    pgPasswordMatchesOnceDecodedUrl: parameters.password === decodedPassword,
    passwordHasResidualPercentEscape: /%[0-9a-f]{2}/i.test(decodedPassword),
    sslEnabled: Boolean(parameters.ssl),
    sslCertificateVerification: parameters.ssl?.rejectUnauthorized === true,
    envFilePath: ENV_FILE_PATH
  };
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

module.exports = { getPool, getConnectionDiagnostics, query, withTransaction, verifyConnection, closePool, parseDatabaseUrl, describeConnectionError };
