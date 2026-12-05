const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');

const ENV_FILE_PATH = path.resolve(__dirname, '.env');
const DATABASE_URL_WAS_IN_PROCESS_ENV = Object.prototype.hasOwnProperty.call(process.env, 'DATABASE_URL');
dotenv.config({ path: ENV_FILE_PATH });

const PORT = process.env.PORT || 3000;
const frontendDir = path.join(__dirname, '..', 'frontend');
const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const habitRoutes = require('./routes/habitRoutes');
const errorHandler = require('./middleware/errorHandler');
const database = require('./config/database');

const app = express();
const isProduction = process.env.NODE_ENV === 'production';
if (isProduction) app.set('trust proxy', 1);

const REQUIRED_SCHEMA = Object.freeze({
  users: ['id', 'full_name', 'email', 'email_verified', 'google_sub', 'mobile_number', 'age', 'account_status', 'role', 'created_at', 'updated_at', 'last_login', 'password_hash'],
  user_profiles: ['user_id', 'profile_picture_url', 'created_at', 'updated_at'],
  habit_templates: ['template_key', 'habit_name', 'category', 'frequency', 'goal', 'position', 'enabled'],
  habits: ['id', 'user_id', 'habit_name', 'description', 'category', 'frequency', 'goal', 'start_date', 'status', 'streak', 'extra_data', 'created_at', 'updated_at'],
  habit_logs: ['id', 'user_id', 'habit_id', 'completion_date', 'completion_status', 'created_at', 'updated_at'],
  otp_challenges: ['id', 'target', 'method', 'otp_hash', 'salt', 'expires_at', 'attempts', 'last_sent_at', 'verified_at', 'challenge_type', 'context', 'provider'],
  otp_cooldowns: ['target', 'last_sent_at'],
  user_sessions: ['session_id', 'user_id', 'role', 'created_at', 'expires_at', 'revoked_at', 'last_seen_at'],
  rate_limit_buckets: ['bucket_key', 'window_started_at', 'request_count', 'updated_at'],
  database_migrations: ['migration_id', 'applied_at']
});
const REQUIRED_INDEXES = [
  'users_email_lower_unique', 'users_google_sub_unique', 'users_mobile_unique', 'users_created_at_idx',
  'habits_user_status_idx', 'habit_logs_user_date_idx', 'habit_logs_status_date_idx',
  'otp_challenges_expiry_idx', 'otp_challenges_type_expiry_idx', 'otp_cooldowns_sent_at_idx',
  'user_sessions_user_expiry_idx', 'user_sessions_expiry_idx', 'rate_limit_updated_at_idx'
];

async function inspectDatabaseSchema() {
  const tableNames = Object.keys(REQUIRED_SCHEMA);
  const [tableResult, columnResult, indexResult] = await Promise.all([
    database.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name = ANY($1::text[])`,
      [tableNames]
    ),
    database.query(
      `SELECT table_name, column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
      [tableNames]
    ),
    database.query(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname = ANY($1::text[])`,
      [REQUIRED_INDEXES]
    )
  ]);

  const existingTables = new Set(tableResult.rows.map(row => row.table_name));
  const existingColumns = new Set(columnResult.rows.map(row => `${row.table_name}.${row.column_name}`));
  const existingIndexes = new Set(indexResult.rows.map(row => row.indexname));
  const missingTables = tableNames.filter(table => !existingTables.has(table));
  const missingColumns = Object.entries(REQUIRED_SCHEMA).flatMap(([table, columns]) =>
    columns.filter(column => !existingColumns.has(`${table}.${column}`)).map(column => `${table}.${column}`)
  );
  const missingIndexes = REQUIRED_INDEXES.filter(index => !existingIndexes.has(index));
  const migrationDir = path.join(__dirname, '..', 'database', 'migrations');
  const migrationFiles = fs.readdirSync(migrationDir)
    .filter(file => /^\d+_[a-z0-9_-]+\.sql$/i.test(file))
    .sort((left, right) => {
      const leftVersion = Number(left.match(/^(\d+)_/)[1]);
      const rightVersion = Number(right.match(/^(\d+)_/)[1]);
      return leftVersion - rightVersion || left.localeCompare(right);
    });
  let pendingMigrations = migrationFiles;
  if (existingTables.has('database_migrations')) {
    const ledger = await database.query('SELECT migration_id FROM database_migrations');
    const appliedMigrations = new Set(ledger.rows.map(row => row.migration_id));
    pendingMigrations = migrationFiles.filter(file => !appliedMigrations.has(file));
  }

  return { missingTables, missingColumns, missingIndexes, pendingMigrations };
}

function schemaErrorDetails(schema) {
  const details = [];
  if (schema.missingTables.length) details.push(`tables: ${schema.missingTables.join(', ')}`);
  if (schema.missingColumns.length) details.push(`columns: ${schema.missingColumns.join(', ')}`);
  if (schema.missingIndexes.length) details.push(`indexes: ${schema.missingIndexes.join(', ')}`);
  if (schema.pendingMigrations.length) details.push(`unapplied migrations: ${schema.pendingMigrations.join(', ')}`);
  return details.join('; ');
}

app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (isProduction) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});

const envAllowedOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map(origin => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const devDefaultOrigins = isProduction
  ? []
  : [
      `http://localhost:${PORT}`,
      `http://127.0.0.1:${PORT}`
    ];

const githubPagesOrigin = 'https://dhananjaykoli2403.github.io';
const allowedOrigins = new Set([...envAllowedOrigins, githubPagesOrigin, ...devDefaultOrigins]);

function corsOptionsDelegate(req, callback) {
  const origin = req.header('Origin');
  const host = req.get('host');
  const forwardedProto = (req.header('x-forwarded-proto') || '').split(',')[0].trim();
  const protocol = forwardedProto || req.protocol;
  const sameOrigin = host ? `${protocol}://${host}` : '';

  // Allow non-browser requests (no Origin header), same-origin requests, and explicitly allowlisted origins
  if (!origin || origin === sameOrigin || allowedOrigins.has(origin)) {
    return callback(null, {
      origin: origin || false,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'Accept'],
      optionsSuccessStatus: 204
    });
  }

  return callback(new Error('Origin is not allowed by CORS'));
}

app.use(cors(corsOptionsDelegate));
app.options('*', cors(corsOptionsDelegate));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(express.static(frontendDir, { index: false, dotfiles: 'deny' }));

app.use('/api', authRoutes);
app.use('/api', userRoutes);
app.use('/api', habitRoutes);
app.use('/api', (req, res) => {
  return res.status(404).json({ success: false, message: 'API endpoint not found.' });
});

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({
      success: false,
      message: 'API endpoint not found.'
    });
  }

  return res.sendFile(
    path.join(frontendDir, 'index.html'),
    error => {
      if (error) next(error);
    }
  );
});

app.use(errorHandler);

let serverStartPromise = null;

async function startServerOnce() {
  console.info('PostgreSQL connection configuration:', database.getConnectionDiagnostics({
    databaseUrlSource: DATABASE_URL_WAS_IN_PROCESS_ENV ? 'process environment' : ENV_FILE_PATH
  }));
  await database.verifyConnection();
  console.log('PostgreSQL connection verified.');
  const schema = await inspectDatabaseSchema();
  const details = schemaErrorDetails(schema);
  if (details) {
    const error = new Error(`Database schema is missing or incomplete. Run npm run db:migrate. Missing schema details: ${details}.`);
    error.code = 'DATABASE_SCHEMA_MISSING';
    throw error;
  }

  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(PORT, '0.0.0.0');
    listener.once('error', reject);
    listener.once('listening', () => resolve(listener));
  });

  console.log('\n========================================');
  console.log('     HABIT TRACKER SERVER STARTED');
  console.log('========================================');
  console.log(`Frontend: http://localhost:${PORT}`);
  console.log(`Backend:  http://localhost:${PORT}/api`);
  console.log('========================================\n');

  const shutdown = async signal => {
    console.log(`Received ${signal}; closing database connections.`);
    server.close(async () => {
      await database.closePool();
      process.exit(0);
    });
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
  return server;
}

function startServer() {
  if (!serverStartPromise) {
    serverStartPromise = startServerOnce().catch(error => {
      serverStartPromise = null;
      throw error;
    });
  }
  return serverStartPromise;
}

async function runServer() {
  try {
    await startServer();
  } catch (error) {
    if (error.code === 'EADDRINUSE') {
      console.error(`Backend startup failed: Port ${PORT} is already in use. Stop the existing Habit Tracker server or set PORT to another available port. No other process was stopped.`);
    } else if (error.code === 'DATABASE_SCHEMA_MISSING') {
      console.error(`Backend startup failed: ${error.message}`);
    } else {
      console.error(`Backend startup failed: ${database.describeConnectionError(error)}`);
    }
    await database.closePool().catch(() => {});
    process.exitCode = 1;
  }
}

if (require.main === module) runServer();

module.exports = { app, startServer };
