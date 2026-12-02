/**
 * ============================================================================
 * Habit Tracker - Authentication API Routes
 *
 * Endpoints:
 * - GET  /api/health           : Backend service health check
 * - POST /api/auth/send-otp    : Send OTP via Email (or SMS)
 * - POST /api/auth/verify-otp  : Verify 6-digit OTP & create session
 * - POST /api/auth/resend-otp  : Resend OTP with cooldown & rate limiting
 * - POST /api/send-otp         : Alias for /api/auth/send-otp
 * - POST /api/verify-otp       : Alias for /api/auth/verify-otp
 * - GET  /api/me               : Get current authenticated user session
 * - POST /api/logout           : Terminate session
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
    service: 'Habit Tracker Backend',
    emailConfigured: otpService.isEmailConfigured(),
    timestamp: new Date().toISOString()
  });
});

async function handleSendOtp(req, res) {
  try {
    const { method = 'email', mobile, email, name, age, type } = req.body || {};

    if (method !== 'mobile' && method !== 'email') {
      return res.status(400).json({
        success: false,
        message: 'Invalid verification method. Choose "email" or "mobile".'
      });
    }

    if (method === 'mobile' && !mobile) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid 10-digit mobile number.'
      });
    }

    if (method === 'email' && (!email || !String(email).includes('@') || !String(email).includes('.'))) {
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
      age: (age !== undefined && age !== null && age !== '') ? parseInt(age, 10) : null,
      type: type || 'signup'
    });

    return res.status(200).json(result);
  } catch (error) {
    const statusCode = error.status || 500;
    const payload = {
      success: false,
      code: error.code || 'OTP_SEND_FAILED',
      message: error.message || 'Unable to send OTP. Please try again.'
    };
    if (error.retryAfterSeconds) {
      payload.retryAfterSeconds = error.retryAfterSeconds;
    }
    return res.status(statusCode).json(payload);
  }
}

async function handleResendOtp(req, res) {
  try {
    const { method = 'email', mobile, email, name, age, type } = req.body || {};

    if (method !== 'mobile' && method !== 'email') {
      return res.status(400).json({
        success: false,
        message: 'Invalid verification method. Choose "email" or "mobile".'
      });
    }

    if (method === 'email' && (!email || !String(email).includes('@'))) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid email address.'
      });
    }

    if (method === 'mobile' && !mobile) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid 10-digit mobile number.'
      });
    }

    const result = await otpService.resendOtp({
      method,
      mobile,
      email,
      name: name ? String(name).trim() : '',
      age: (age !== undefined && age !== null && age !== '') ? parseInt(age, 10) : null,
      type: type || 'signup'
    });

    return res.status(200).json(result);
  } catch (error) {
    const statusCode = error.status || 500;
    const payload = {
      success: false,
      code: error.code || 'OTP_RESEND_FAILED',
      message: error.message || 'Unable to resend OTP. Please try again.'
    };
    if (error.retryAfterSeconds) {
      payload.retryAfterSeconds = error.retryAfterSeconds;
    }
    return res.status(statusCode).json(payload);
  }
}

async function handleVerifyOtp(req, res) {
  try {
    const { method = 'email', mobile, email, otp, name, age } = req.body || {};

    if (!otp || !/^\d{6}$/.test(String(otp).trim())) {
      return res.status(400).json({
        success: false,
        message: 'Invalid OTP. Please enter the 6-digit numeric code.'
      });
    }

    const result = await otpService.verifyOtp({
      method,
      mobile,
      email,
      otp: String(otp).trim(),
      name: name ? String(name).trim() : '',
      age: (age !== undefined && age !== null && age !== '') ? parseInt(age, 10) : null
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
}

router.post('/auth/send-otp', sendOtpLimit, handleSendOtp);
router.post('/auth/resend-otp', sendOtpLimit, handleResendOtp);
router.post('/auth/verify-otp', verifyOtpLimit, handleVerifyOtp);

// Backward-compatible aliases
router.post('/send-otp', sendOtpLimit, handleSendOtp);
router.post('/resend-otp', sendOtpLimit, handleResendOtp);
router.post('/verify-otp', verifyOtpLimit, handleVerifyOtp);

/**
 * Get Current User Profile Endpoint
 * GET /api/me
 */
router.get('/me', requireAuth, (req, res) => {
  const persistedProfile = req.user.role === 'owner' ? null : userService.getUserProfile(req.user.id);
  return res.status(200).json({
    authenticated: true,
    user: persistedProfile || {
      id: req.user.id || '',
      name: req.user.name || 'User',
      age: req.user.age ?? null,
      email: req.user.email || '',
      mobile: req.user.mobile || '',
      profilePicture: null,
      createdAt: null,
      role: req.user.role || 'user'
    }
  });
});

function getAuthenticatedProfile(req) {
  if (req.user.role === 'owner') return null;
  return userService.getUserProfile(req.user.id);
}

router.get('/profile', requireAuth, (req, res) => {
  const profile = getAuthenticatedProfile(req);
  if (!profile) {
    return res.status(404).json({ success: false, message: 'Profile not found.' });
  }
  return res.status(200).json({ success: true, profile });
});

router.put('/profile', requireAuth, (req, res) => {
  const { name, age, mobile, profilePicture } = req.body || {};
  const cleanName = typeof name === 'string' ? name.trim() : '';
  if (cleanName.length < 2 || cleanName.length > 80) {
    return res.status(400).json({ success: false, message: 'Full name must be between 2 and 80 characters.' });
  }

  const cleanAge = age === '' || age === null || age === undefined ? null : Number(age);
  if (cleanAge !== null && (!Number.isInteger(cleanAge) || cleanAge < 1 || cleanAge > 120)) {
    return res.status(400).json({ success: false, message: 'Age must be a whole number between 1 and 120.' });
  }

  const cleanMobile = typeof mobile === 'string' ? mobile.trim() : '';
  const mobileDigits = cleanMobile.replace(/\D/g, '');
  if (cleanMobile && (mobileDigits.length < 10 || mobileDigits.length > 15
    || !/^\+?[\d\s().-]+$/.test(cleanMobile))) {
    return res.status(400).json({ success: false, message: 'Enter a valid mobile number with 10 to 15 digits.' });
  }

  let cleanPicture = profilePicture === undefined ? undefined : null;
  if (profilePicture !== undefined && profilePicture !== null && typeof profilePicture !== 'string') {
    return res.status(400).json({ success: false, message: 'Upload a PNG, JPEG, or WebP profile picture.' });
  }
  if (profilePicture) {
    if (profilePicture.length > 720000) {
      return res.status(400).json({ success: false, message: 'Profile pictures must be 512 KB or smaller.' });
    }
    const match = profilePicture.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
    if (!match) {
      return res.status(400).json({ success: false, message: 'Upload a PNG, JPEG, or WebP profile picture.' });
    }
    const imageBytes = Buffer.from(match[2], 'base64');
    if (!imageBytes.length || imageBytes.length > 512 * 1024) {
      return res.status(400).json({ success: false, message: 'Profile pictures must be 512 KB or smaller.' });
    }
    cleanPicture = profilePicture;
  }

  try {
    const profile = userService.updateUserProfile(req.user.id, {
      name: cleanName,
      age: cleanAge,
      mobile: cleanMobile,
      profilePicture: cleanPicture
    });
    if (!profile) {
      return res.status(404).json({ success: false, message: 'Profile not found.' });
    }
    return res.status(200).json({ success: true, message: 'Profile updated successfully.', profile });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      code: error.code || 'PROFILE_UPDATE_FAILED',
      message: error.status ? error.message : 'Unable to save your profile right now.'
    });
  }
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
