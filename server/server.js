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
const allowedOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map(origin => origin.trim())
  .filter(Boolean);

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error('Origin is not allowed by CORS'));
  },
  methods: ['GET', 'POST', 'PUT', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Accept']
}));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));

app.use('/api', authRoutes);
app.use('/api/habits', habitsRoutes);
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
  return res.status(500).json({ success: false, message: 'Internal server error.' });
});

app.listen(PORT, () => {
  console.log(`Habit Tracker is running at http://localhost:${PORT}`);
});
