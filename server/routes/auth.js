/**
 * ============================================================================
 * Habit Tracker - Authentication API Routes
 *
 * Endpoints:
 * - GET  /api/health      : Backend service health check
 * - POST /api/send-otp    : Send real OTP via SMS or Email
 * - POST /api/verify-otp  : Verify 6-digit OTP & create session
 * - GET  /api/me          : Get current authenticated user session
 * - POST /api/logout      : Terminate session
 * ============================================================================
 */

const express = require('express');
const router = express.Router();
const otpService = require('../services/otpService');
const userService = require('../services/userService');
const crypto = require('crypto');
const { requireAuth, requireOwner } = require('../middleware/auth');

const requestWindows = new Map();
function rateLimit(maxRequests, windowMs, keyPrefix) {
  return (req, res, next) => {
    const key = `${keyPrefix}:${req.ip}`;
    const now = Date.now();
    let window = requestWindows.get(key);
    if (!window || now - window.startedAt >= windowMs) {
      window = { startedAt: now, count: 0 };
      requestWindows.set(key, window);
    }
    window.count++;
    if (window.count > maxRequests) {
      const retryAfter = Math.max(1, Math.ceil((windowMs - (now - window.startedAt)) / 1000));
      res.set('Retry-After', String(retryAfter));
      return res.status(429).json({ success: false, message: 'Too many requests. Please try again later.' });
    }
    next();
  };
}

const sendOtpLimit = rateLimit(5, 15 * 60 * 1000, 'send-otp');
const verifyOtpLimit = rateLimit(10, 15 * 60 * 1000, 'verify-otp');
const ownerLoginLimit = rateLimit(5, 15 * 60 * 1000, 'owner-login');

/**
 * Health Check Endpoint
 * GET /api/health
 */
router.get('/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'Habit Tracker Backend'
  });
});

/**
 * Send OTP Endpoint
 * POST /api/send-otp
 *
 * Body:
 * {
 *   "method": "mobile" | "email",
 *   "mobile": "9876543210" | "+91XXXXXXXXXX",
 *   "email": "user@example.com",
 *   "name": "User Name",
 *   "age": 24,
 *   "type": "login" | "signup"
 * }
 */
router.post('/send-otp', sendOtpLimit, async (req, res) => {
  try {
    const { method, mobile, email, name, age, type } = req.body;

    if (!method || (method !== 'mobile' && method !== 'email')) {
      return res.status(400).json({
        success: false,
        message: 'Invalid verification method. Choose "mobile" or "email".'
      });
    }

    if (method === 'mobile' && !mobile) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid 10-digit mobile number.'
      });
    }

    if (method === 'email' && (!email || !email.includes('@') || !email.includes('.'))) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid email address.'
      });
    }

    const result = await otpService.requestOtp({
      method,
      mobile,
      email,
      name: name ? String(name).trim() : '',
      age: age ? parseInt(age, 10) : null,
      type: type || 'login'
    });

    return res.status(200).json(result);
  } catch (error) {
    const statusCode = error.status || 500;
    return res.status(statusCode).json({
      success: false,
      code: error.code || 'OTP_SEND_FAILED',
      message: error.message || 'Unable to send OTP. Please try again.'
    });
  }
});

/**
 * Verify OTP Endpoint
 * POST /api/verify-otp
 *
 * Body:
 * {
 *   "method": "mobile" | "email",
 *   "mobile": "+91XXXXXXXXXX",
 *   "email": "user@example.com",
 *   "otp": "123456",
 *   "name": "User Name",
 *   "age": 24
 * }
 */
router.post('/verify-otp', verifyOtpLimit, async (req, res) => {
  try {
    const { method, mobile, email, otp, name, age } = req.body;

    if (!otp || String(otp).trim().length !== 6) {
      return res.status(400).json({
        success: false,
        message: 'Invalid OTP. Please enter the 6-digit code.'
      });
    }

    const result = await otpService.verifyOtp({
      method: method || 'mobile',
      mobile,
      email,
      otp: String(otp).trim(),
      name: name ? String(name).trim() : '',
      age: age ? parseInt(age, 10) : null
    });

    return res.status(200).json(result);
  } catch (error) {
    const statusCode = error.status || 400;
    return res.status(statusCode).json({
      success: false,
      code: error.code || 'INVALID_OTP',
      message: error.message || 'Invalid OTP. Please try again.'
    });
  }
});

/**
 * Get Current User Profile Endpoint
 * GET /api/me
 */
router.get('/me', requireAuth, (req, res) => {
  return res.status(200).json({
    authenticated: true,
    user: {
      id: req.user.id || '',
      name: req.user.name || 'User',
      age: req.user.age || null,
      email: req.user.email || '',
      mobile: req.user.mobile || '',
      role: req.user.role || 'user'
    }
  });
});

/**
 * Owner Analytics Endpoint
 * GET /api/owner/stats
 */
router.post('/owner/login', ownerLoginLimit, (req, res) => {
  const configuredCode = process.env.OWNER_ACCESS_CODE;
  const accessCode = req.body && req.body.accessCode;
  if (!configuredCode || configuredCode.length < 20) {
    return res.status(503).json({ success: false, message: 'Owner access is not configured. Set OWNER_ACCESS_CODE in server/.env.' });
  }
  if (typeof accessCode !== 'string') {
    return res.status(401).json({ success: false, message: 'Invalid owner access code.' });
  }
  const supplied = Buffer.from(accessCode);
  const expected = Buffer.from(configuredCode);
  if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) {
    return res.status(401).json({ success: false, message: 'Invalid owner access code.' });
  }
  const token = otpService.generateSessionToken({ id: 'owner', role: 'owner', name: 'Owner' });
  return res.status(200).json({ success: true, token, user: { id: 'owner', role: 'owner', name: 'Owner' } });
});

router.get('/owner/stats', requireOwner, (req, res) => {
  try {
    const stats = userService.getOwnerStats();
    return res.status(200).json({
      success: true,
      stats
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve owner stats: ' + error.message
    });
  }
});

/**
 * Logout Endpoint
 * POST /api/logout
 */
router.post('/logout', requireAuth, (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Logged out successfully.'
  });
});

module.exports = router;
