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

function rateLimit(maxRequests, windowMs, keyPrefix) {
  return async (req, res, next) => {
    try {
      const limit = await userService.consumeRateLimit(`${keyPrefix}:${req.ip}`, maxRequests, windowMs);
      if (!limit.allowed) {
        res.set('Retry-After', String(limit.retryAfterSeconds));
        return res.status(429).json({ success: false, message: 'Too many requests. Please try again later.' });
      }
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

const sendOtpLimit = rateLimit(5, 15 * 60 * 1000, 'send-otp');
const verifyOtpLimit = rateLimit(10, 15 * 60 * 1000, 'verify-otp');
const ownerLoginLimit = rateLimit(5, 15 * 60 * 1000, 'owner-login');

/**
 * Health Check Endpoint
 * GET /api/health
 */
router.get('/health', async (req, res) => {
  try {
    await require('../../database/connection').verifyConnection();
    return res.status(200).json({ status: 'ok', service: 'Habit Tracker Backend', database: 'connected', emailConfigured: otpService.isEmailConfigured(), timestamp: new Date().toISOString() });
  } catch (error) {
    return res.status(503).json({ status: 'unavailable', service: 'Habit Tracker Backend', database: 'unavailable', timestamp: new Date().toISOString() });
  }
});

async function handleSendOtp(req, res) {
  try {
    const { method = 'email', mobile, email, name, age } = req.body || {};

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
      type: 'signup'
    });

    return res.status(200).json(result);
  } catch (error) {
    const statusCode = error.status || 500;
    const payload = {
      success: false,
      code: error.code || 'OTP_SEND_FAILED',
      message: error.status && error.status < 500 ? error.message : 'Unable to send OTP. Please try again.'
    };
    if (error.retryAfterSeconds) {
      payload.retryAfterSeconds = error.retryAfterSeconds;
    }
    return res.status(statusCode).json(payload);
  }
}

async function handleLoginOtp(req, res) {
  try {
    const { method = 'email', email, mobile } = req.body || {};
    if (method !== 'email' && method !== 'mobile') {
      return res.status(400).json({ success: false, message: 'Invalid verification method.' });
    }
    const account = method === 'mobile'
      ? await userService.findUserByMobile(mobile)
      : await userService.findUserByEmail(email);
    if (!account || account.accountStatus !== 'active') {
      return res.status(404).json({ success: false, message: 'No active account was found. Register with OTP first.' });
    }
    const result = await otpService.requestOtp({
      method,
      email: account.email,
      mobile: account.mobile,
      name: account.name,
      age: account.age,
      type: 'login'
    });
    return res.status(200).json(result);
  } catch (error) {
    const status = error.status || 500;
    return res.status(status).json({
      success: false,
      code: error.code || 'OTP_SEND_FAILED',
      message: status < 500 ? error.message : 'Unable to send a sign-in code right now.'
    });
  }
}

async function handleResendOtp(req, res) {
  try {
    const { method = 'email', mobile, email, name, age } = req.body || {};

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
      type: 'signup'
    });

    return res.status(200).json(result);
  } catch (error) {
    const statusCode = error.status || 500;
    const payload = {
      success: false,
      code: error.code || 'OTP_RESEND_FAILED',
      message: error.status && error.status < 500 ? error.message : 'Unable to resend OTP. Please try again.'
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
    const statusCode = error.status || 500;
    return res.status(statusCode).json({
      success: false,
      code: error.code || (statusCode >= 500 ? 'OTP_VERIFICATION_FAILED' : 'INVALID_OTP'),
      message: statusCode >= 500 ? 'Unable to verify this code right now. Please try again.' : (error.message || 'Invalid OTP. Please try again.')
    });
  }
}

router.post('/auth/send-otp', sendOtpLimit, handleSendOtp);
router.post('/auth/register', sendOtpLimit, handleSendOtp);
router.post('/auth/login', sendOtpLimit, handleLoginOtp);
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
router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const persistedProfile = req.user.role === 'owner' ? null : await userService.getUserProfile(req.user.id);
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
  } catch (error) {
    return next(error);
  }
});

function getAuthenticatedProfile(req) {
  if (req.user.role === 'owner') return null;
  return userService.getUserProfile(req.user.id);
}

router.get('/profile', requireAuth, async (req, res, next) => {
  try {
    const profile = await getAuthenticatedProfile(req);
    if (!profile) {
      return res.status(404).json({ success: false, message: 'Profile not found.' });
    }
    return res.status(200).json({ success: true, profile });
  } catch (error) {
    return next(error);
  }
});

router.put('/profile', requireAuth, async (req, res) => {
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
    const profile = await userService.updateUserProfile(req.user.id, {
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

router.post('/profile/change-email', requireAuth, sendOtpLimit, async (req, res, next) => {
  try {
    const email = req.body && typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
    }
    const current = await userService.getUserProfile(req.user.id);
    if (!current) return res.status(404).json({ success: false, message: 'Profile not found.' });
    if (current.email.toLowerCase() === email) {
      return res.status(400).json({ success: false, message: 'That email address is already on your account.' });
    }
    const existing = await userService.findUserByEmail(email);
    if (existing && existing.id !== req.user.id) {
      return res.status(409).json({ success: false, code: 'EMAIL_ALREADY_IN_USE', message: 'This email address is already associated with another account.' });
    }
    const result = await otpService.requestOtp({
      method: 'email', email, name: current.name, type: 'email_change', userId: req.user.id
    });
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    return next(error);
  }
});

router.post('/profile/change-email/verify', requireAuth, verifyOtpLimit, async (req, res, next) => {
  try {
    const profile = await otpService.verifyEmailChangeOtp({
      email: req.body && req.body.email,
      otp: req.body && req.body.otp,
      userId: req.user.id
    });
    if (!profile) return res.status(404).json({ success: false, message: 'Profile not found.' });
    return res.status(200).json({ success: true, message: 'Email address verified and updated.', profile });
  } catch (error) {
    return next(error);
  }
});

/**
 * Owner Analytics Endpoint
 * GET /api/owner/stats
 */
router.post('/owner/login', ownerLoginLimit, async (req, res, next) => {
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
  try {
    const token = await otpService.generateSessionToken({ id: 'owner', role: 'owner', name: 'Owner' });
    return res.status(200).json({ success: true, token, user: { id: 'owner', role: 'owner', name: 'Owner' } });
  } catch (error) {
    return next(error);
  }
});

router.get('/owner/stats', requireOwner, async (req, res) => {
  try {
    const stats = await userService.getOwnerStats();
    return res.status(200).json({
      success: true,
      stats
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve owner stats.'
    });
  }
});

/**
 * Logout Endpoint
 * POST /api/logout
 */
router.post('/logout', requireAuth, async (req, res, next) => {
  try {
    await userService.revokeSession(req.user.jti, req.user.id, req.user.role || 'user');
    return res.status(200).json({ success: true, message: 'Logged out successfully.' });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
