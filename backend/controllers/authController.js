const crypto = require('crypto');
const otpService = require('../services/otpService');
const userService = require('../services/userService');
const database = require('../config/database');

async function health(req, res) {
  try {
    await database.verifyConnection();
    return res.status(200).json({
      status: 'ok',
      service: 'Habit Tracker Backend',
      database: 'connected',
      emailConfigured: otpService.isEmailConfigured(),
      timestamp: new Date().toISOString()
    });
  } catch {
    return res.status(503).json({
      status: 'unavailable',
      service: 'Habit Tracker Backend',
      database: 'unavailable',
      timestamp: new Date().toISOString()
    });
  }
}

async function sendOtp(req, res) {
  try {
    const { method = 'email', mobile, email, name, age } = req.body || {};
    if (method !== 'mobile' && method !== 'email') {
      return res.status(400).json({ success: false, message: 'Invalid verification method. Choose "email" or "mobile".' });
    }
    if (method === 'mobile' && !mobile) {
      return res.status(400).json({ success: false, message: 'Please enter a valid 10-digit mobile number.' });
    }
    if (method === 'email' && (!email || !String(email).includes('@') || !String(email).includes('.'))) {
      return res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
    }

    const result = await otpService.requestOtp({
      method, mobile, email, name: name ? String(name).trim() : '',
      age: age !== undefined && age !== null && age !== '' ? parseInt(age, 10) : null,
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
    if (error.retryAfterSeconds) payload.retryAfterSeconds = error.retryAfterSeconds;
    return res.status(statusCode).json(payload);
  }
}

async function loginOtp(req, res) {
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

async function resendOtp(req, res) {
  try {
    const { method = 'email', mobile, email, name, age } = req.body || {};
    if (method !== 'mobile' && method !== 'email') {
      return res.status(400).json({ success: false, message: 'Invalid verification method. Choose "email" or "mobile".' });
    }
    if (method === 'email' && (!email || !String(email).includes('@'))) {
      return res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
    }
    if (method === 'mobile' && !mobile) {
      return res.status(400).json({ success: false, message: 'Please enter a valid 10-digit mobile number.' });
    }

    const result = await otpService.resendOtp({
      method, mobile, email, name: name ? String(name).trim() : '',
      age: age !== undefined && age !== null && age !== '' ? parseInt(age, 10) : null,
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
    if (error.retryAfterSeconds) payload.retryAfterSeconds = error.retryAfterSeconds;
    return res.status(statusCode).json(payload);
  }
}

async function verifyOtp(req, res) {
  try {
    const { method = 'email', mobile, email, otp, name, age } = req.body || {};
    if (!otp || !/^\d{6}$/.test(String(otp).trim())) {
      return res.status(400).json({ success: false, message: 'Invalid OTP. Please enter the 6-digit numeric code.' });
    }
    const result = await otpService.verifyOtp({
      method, mobile, email, otp: String(otp).trim(),
      name: name ? String(name).trim() : '',
      age: age !== undefined && age !== null && age !== '' ? parseInt(age, 10) : null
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

async function ownerLogin(req, res, next) {
  const configuredCode = process.env.OWNER_ACCESS_CODE;
  const accessCode = req.body && req.body.accessCode;
  if (!configuredCode || configuredCode.length < 20) {
    return res.status(503).json({ success: false, message: 'Owner access is not configured. Set OWNER_ACCESS_CODE in backend/.env.' });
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
}

async function logout(req, res, next) {
  try {
    await userService.revokeSession(req.user.jti, req.user.id, req.user.role || 'user');
    return res.status(200).json({ success: true, message: 'Logged out successfully.' });
  } catch (error) {
    return next(error);
  }
}

module.exports = { health, sendOtp, loginOtp, resendOtp, verifyOtp, ownerLogin, logout };
