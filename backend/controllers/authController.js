const crypto = require('crypto');
const otpService = require('../services/otpService');
const passwordService = require('../services/passwordService');
const userService = require('../services/userService');
const googleAuthService = require('../services/googleAuthService');
const database = require('../config/database');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sendAuthError(res, error, fallbackMessage) {
  const status = Number(error && error.status) || 500;
  if (status >= 500) {
    console.error('Authentication request failed:', {
      code: error.code || error.name || 'AUTH_REQUEST_FAILED'
    });
  }
  return res.status(status).json({
    success: false,
    code: error && error.code ? error.code : 'AUTH_REQUEST_FAILED',
    message: status < 500 || error.expose === true ? error.message : fallbackMessage,
    ...(error && error.retryAfterSeconds ? { retryAfterSeconds: error.retryAfterSeconds } : {})
  });
}

function safeUser(account) {
  return {
    id: account.id,
    name: account.name,
    age: account.age,
    email: account.email,
    emailVerified: Boolean(account.emailVerified),
    mobile: account.mobile,
    profilePicture: account.profilePicture || null,
    role: account.role || 'user'
  };
}

function googleConfig(req, res) {
  const clientId = googleAuthService.getGoogleClientId();
  return res.status(200).json({ success: true, enabled: Boolean(clientId), clientId: clientId || null });
}

async function googleLogin(req, res) {
  try {
    const identity = await googleAuthService.verifyGoogleIdToken(req.body && req.body.idToken);
    const account = await userService.createOrLinkGoogleUser(identity);
    const token = await otpService.generateSessionToken(account);
    return res.status(200).json({ success: true, token, user: safeUser(account) });
  } catch (error) {
    return sendAuthError(res, error, 'Unable to sign in with Google right now. Please try again.');
  }
}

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
  } catch (error) {
    console.error('Database health check failed:', database.describeConnectionError(error));
    return res.status(503).json({
      status: 'unavailable',
      service: 'Habit Tracker Backend',
      database: 'unavailable',
      timestamp: new Date().toISOString()
    });
  }
}

async function register(req, res) {
  try {
    const body = req.body || {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const mobile = typeof body.mobile === 'string' ? body.mobile.trim() : '';
    const age = Number(body.age);
    if (name.length < 2 || name.length > 80) {
      return res.status(400).json({ success: false, code: 'INVALID_NAME', message: 'Full name must be between 2 and 80 characters.' });
    }
    if (!Number.isInteger(age) || age < 1 || age > 120) {
      return res.status(400).json({ success: false, code: 'INVALID_AGE', message: 'Age must be a whole number between 1 and 120.' });
    }
    if (email.length > 254 || !EMAIL_REGEX.test(email)) {
      return res.status(400).json({ success: false, code: 'INVALID_EMAIL', message: 'Enter a valid email address.' });
    }
    const normalizedMobile = userService.normalizeMobile(mobile);
    const mobileDigits = normalizedMobile.replace(/\D/g, '');
    if (mobileDigits.length < 10 || mobileDigits.length > 15) {
      return res.status(400).json({ success: false, code: 'INVALID_MOBILE', message: 'Enter a valid mobile number with 10 to 15 digits.' });
    }
    passwordService.validatePassword(body.password);
    passwordService.validatePasswordConfirmation(body.password, body.confirmPassword);

    const [emailAccount, mobileAccount] = await Promise.all([
      userService.findUserByEmail(email),
      userService.findUserByMobile(normalizedMobile)
    ]);
    if (emailAccount || mobileAccount) {
      return res.status(409).json({ success: false, code: 'ACCOUNT_ALREADY_EXISTS', message: 'An account already uses that email or mobile number. Sign in or reset your password.' });
    }

    const passwordHash = await passwordService.hashPassword(body.password);
    const result = await otpService.requestOtp({
      method: 'email', name, age, email, mobile: normalizedMobile,
      type: 'signup', passwordHash
    });
    return res.status(200).json(result);
  } catch (error) {
    return sendAuthError(res, error, 'Unable to start registration right now. Please try again.');
  }
}

async function passwordLogin(req, res) {
  try {
    const email = typeof (req.body && req.body.email) === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = req.body && req.body.password;
    if (email.length > 254 || !EMAIL_REGEX.test(email) || typeof password !== 'string' || !password) {
      return res.status(400).json({ success: false, code: 'INVALID_CREDENTIALS', message: 'Enter a valid email address and password.' });
    }
    const account = await userService.findUserForPasswordAuth(email);
    const valid = account && account.accountStatus === 'active' && account.emailVerified
      ? await passwordService.verifyPassword(password, account.passwordHash)
      : false;
    if (!valid) {
      return res.status(401).json({ success: false, code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.' });
    }

    await userService.recordSuccessfulLogin(account.id);
    const token = await otpService.generateSessionToken(account);
    return res.status(200).json({ success: true, token, user: safeUser(account) });
  } catch (error) {
    return sendAuthError(res, error, 'Unable to sign in right now. Please try again.');
  }
}

async function login(req, res) {
  if (!req.body || !Object.prototype.hasOwnProperty.call(req.body, 'password')) return loginOtp(req, res);
  return passwordLogin(req, res);
}

async function forgotPassword(req, res) {
  const email = typeof (req.body && req.body.email) === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (email.length > 254 || !EMAIL_REGEX.test(email)) {
    return res.status(400).json({ success: false, code: 'INVALID_EMAIL', message: 'Enter a valid email address.' });
  }
  if (!otpService.isEmailConfigured()) {
    return res.status(503).json({ success: false, code: 'EMAIL_OTP_NOT_CONFIGURED', message: 'Password recovery email is not configured. Set Resend or SMTP settings in backend/.env.' });
  }

  try {
    const account = await userService.findUserByEmail(email);
    if (account && account.accountStatus === 'active') {
      await otpService.requestOtp({
        method: 'email', email, name: account.name, type: 'password_reset', userId: account.id
      });
    }
    return res.status(200).json({
      success: true,
      message: 'If an active account uses that email, a password reset code has been sent.'
    });
  } catch (error) {
    return sendAuthError(res, error, 'Unable to start password recovery right now. Please try again.');
  }
}

async function resetPassword(req, res) {
  try {
    const body = req.body || {};
    passwordService.validatePassword(body.password);
    passwordService.validatePasswordConfirmation(body.password, body.confirmPassword);
    const passwordHash = await passwordService.hashPassword(body.password);
    await otpService.resetPasswordWithOtp({ email: body.email, otp: body.otp, passwordHash });
    return res.status(200).json({ success: true, message: 'Password updated. Sign in with your new password.' });
  } catch (error) {
    return sendAuthError(res, error, 'Unable to reset the password right now. Please try again.');
  }
}

async function changePassword(req, res) {
  try {
    const body = req.body || {};
    passwordService.validatePassword(body.newPassword);
    passwordService.validatePasswordConfirmation(body.newPassword, body.confirmPassword);
    const account = await userService.findUserForPasswordAuthById(req.user.id);
    if (!account || account.id !== req.user.id || account.accountStatus !== 'active') {
      return res.status(401).json({ success: false, code: 'ACCOUNT_UNAVAILABLE', message: 'Sign in again to change your password.' });
    }
    if (account.passwordHash) {
      const validCurrent = await passwordService.verifyPassword(body.currentPassword, account.passwordHash);
      if (!validCurrent) return res.status(400).json({ success: false, code: 'CURRENT_PASSWORD_INCORRECT', message: 'Current password is incorrect.' });
    } else if (!account.emailVerified) {
      return res.status(403).json({ success: false, code: 'EMAIL_NOT_VERIFIED', message: 'Verify your email with password recovery before setting a password.' });
    }

    const passwordHash = await passwordService.hashPassword(body.newPassword);
    const updated = await userService.updatePassword({
      userId: account.id,
      expectedPasswordHash: account.passwordHash,
      passwordHash,
      currentSessionId: req.user.jti
    });
    if (!updated) return res.status(409).json({ success: false, code: 'PASSWORD_CHANGED', message: 'Your password changed in another request. Refresh and try again.' });
    return res.status(200).json({ success: true, message: 'Password updated successfully.' });
  } catch (error) {
    return sendAuthError(res, error, 'Unable to change the password right now. Please try again.');
  }
}

async function currentUser(req, res, next) {
  try {
    if (req.user.role === 'owner') {
      return res.status(200).json({ success: true, user: { id: req.user.id, name: req.user.name || 'Owner', role: 'owner' } });
    }
    const user = await userService.getUserProfile(req.user.id);
    if (!user) return res.status(404).json({ success: false, code: 'USER_NOT_FOUND', message: 'Account not found.' });
    return res.status(200).json({ success: true, user });
  } catch (error) {
    return next(error);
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
      message: error.status && error.status < 500 || error.expose === true
        ? error.message
        : 'Unable to send OTP. Please try again.'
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
    if (method === 'email') {
      const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
      if (normalizedEmail.length > 254 || !EMAIL_REGEX.test(normalizedEmail)) {
        return res.status(400).json({ success: false, code: 'INVALID_EMAIL', message: 'Enter a valid email address.' });
      }
    } else {
      const mobileDigits = typeof mobile === 'string' ? mobile.replace(/\D/g, '') : '';
      if (mobileDigits.length < 10 || mobileDigits.length > 15) {
        return res.status(400).json({ success: false, code: 'INVALID_MOBILE', message: 'Enter a valid mobile number.' });
      }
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
      message: status < 500 || error.expose === true
        ? error.message
        : 'Unable to send a sign-in code right now.'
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
      message: error.status && error.status < 500 || error.expose === true
        ? error.message
        : 'Unable to resend OTP. Please try again.'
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

module.exports = {
  health, sendOtp, register, login, loginOtp, resendOtp, verifyOtp, googleConfig, googleLogin,
  forgotPassword, resetPassword, changePassword, currentUser, ownerLogin, logout
};
