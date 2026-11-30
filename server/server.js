const path = require('path');
const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '.env') });

const PORT = Number.parseInt(process.env.PORT, 10) || 3000;
const frontendDir = path.join(__dirname, '..');
const authRoutes = require('./routes/auth');
const habitsRoutes = require('./routes/habits');

const app = express();
const isProduction = process.env.NODE_ENV === 'production';

const envAllowedOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map(origin => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const devDefaultOrigins = isProduction
  ? []
  : [
      `http://localhost:${PORT}`,
      `http://127.0.0.1:${PORT}`,
      'http://localhost:5500',
      'http://127.0.0.1:5500',
      'http://localhost:5173',
      'http://127.0.0.1:5173'
    ];

const productionDefaultOrigins = isProduction
  ? ['https://dhananjaykoli2403.github.io']
  : [];

const allowedOrigins = new Set([...envAllowedOrigins, ...productionDefaultOrigins, ...devDefaultOrigins]);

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

app.use('/api', authRoutes);
app.use('/api/habits', habitsRoutes);
app.use('/api', (req, res) => {
  return res.status(404).json({ success: false, message: 'API endpoint not found.' });
});
app.get('/api-config.js', (req, res) => res.sendFile(path.join(frontendDir, 'api-config.js')));
app.get('/style.css', (req, res) => res.sendFile(path.join(frontendDir, 'style.css')));
app.get('/index.html', (req, res) => res.sendFile(path.join(frontendDir, 'index.html')));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ success: false, message: 'API endpoint not found.' });
  }
  return res.sendFile(path.join(frontendDir, 'index.html'), error => {
    if (error) next(error);
  });
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.message === 'Origin is not allowed by CORS') {
    return res.status(403).json({ success: false, message: error.message });
  }
  console.error('Request failed:', error.message);
  if (error instanceof SyntaxError && error.status === 400 && Object.prototype.hasOwnProperty.call(error, 'body')) {
    return res.status(400).json({ success: false, message: 'Request body must contain valid JSON.' });
  }
  if (error.status === 413) {
    return res.status(413).json({ success: false, message: 'Request body is too large.' });
  }
  return res.status(500).json({ success: false, message: 'Internal server error.' });
});

app.listen(PORT, () => {
  console.log(`Habit Tracker is running at http://localhost:${PORT}`);
});
