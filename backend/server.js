const path = require('path');
const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');

const ENV_FILE_PATH = path.resolve(__dirname, '.env');
const DATABASE_URL_WAS_IN_PROCESS_ENV = Object.prototype.hasOwnProperty.call(process.env, 'DATABASE_URL');
dotenv.config({ path: ENV_FILE_PATH });

const PORT = Number.parseInt(process.env.PORT, 10) || 3000;
const frontendDir = path.join(__dirname, '..', 'frontend');
const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const habitRoutes = require('./routes/habitRoutes');
const errorHandler = require('./middleware/errorHandler');
const database = require('./config/database');

const app = express();
const isProduction = process.env.NODE_ENV === 'production';
if (isProduction) app.set('trust proxy', 1);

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

async function startServer() {
  console.info('PostgreSQL connection configuration:', database.getConnectionDiagnostics({
    databaseUrlSource: DATABASE_URL_WAS_IN_PROCESS_ENV ? 'process environment' : ENV_FILE_PATH
  }));
  await database.verifyConnection();
  console.log('PostgreSQL connection verified.');
  const schema = await database.query(`SELECT
    to_regclass('public.users') AS users_table,
    to_regclass('public.user_profiles') AS profiles_table,
    to_regclass('public.habit_templates') AS templates_table,
    to_regclass('public.habits') AS habits_table,
    to_regclass('public.habit_logs') AS logs_table,
    to_regclass('public.otp_challenges') AS otp_table,
    to_regclass('public.otp_cooldowns') AS cooldowns_table,
    to_regclass('public.user_sessions') AS sessions_table,
    to_regclass('public.rate_limit_buckets') AS rate_limits_table,
    to_regclass('public.database_migrations') AS migrations_table,
    EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'password_hash'
    ) AS password_hash_column,
    EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'google_sub'
    ) AS google_sub_column`);
  if (Object.values(schema.rows[0]).some(table => !table)) {
    const error = new Error('Database schema is missing or incomplete. Run npm run db:migrate before starting the API.');
    error.code = 'DATABASE_SCHEMA_MISSING';
    throw error;
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
  console.log('\n========================================');
  console.log('     HABIT TRACKER SERVER STARTED');
  console.log('========================================');
  console.log(`Frontend: http://localhost:${PORT}`);
  console.log(`Backend:  http://localhost:${PORT}/api`);
  console.log('========================================\n');
});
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

startServer().catch(async error => {
  if (error.code === 'DATABASE_SCHEMA_MISSING') console.error(`Backend startup failed: ${error.message}`);
  else console.error(`Backend startup failed: ${database.describeConnectionError(error)}`);
  await database.closePool().catch(() => {});
  process.exitCode = 1;
});
