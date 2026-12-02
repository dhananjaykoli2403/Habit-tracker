/**
 * ============================================================================
 * Habit Tracker - Real OTP Authentication & Delivery Service
 *
 * Capabilities:
 * - Real SMS OTP Delivery via Twilio Verify Service & Twilio SMS API
 * - Real Email OTP Delivery via Resend REST API & Nodemailer SMTP
 * - Secure Server-Side Cryptographic OTP Generation & Verification
 * - Rate Limiting, 5-Minute Expiry, 30s Resend Cooldown, Max 5 Attempts
 * - Cryptographic Session JWT Token Creation & Verification
 * ============================================================================
 */

const crypto = require('crypto');
const userService = require('./userService');
const { sendEmailOtp, isEmailConfigured } = require('./emailService');

// Configuration
const OTP_EXPIRY_MS = (parseInt(process.env.OTP_EXPIRY_MINUTES, 10) || 5) * 60 * 1000; // 5 minutes
const RESEND_COOLDOWN_MS = (parseInt(process.env.OTP_RESEND_COOLDOWN_SECONDS, 10) || 30) * 1000; // 30 seconds
const MAX_ATTEMPTS = parseInt(process.env.MAX_VERIFICATION_ATTEMPTS, 10) || 5;
const SESSION_SECRET = process.env.SESSION_SECRET;
if (!SESSION_SECRET || SESSION_SECRET.length < 32 || SESSION_SECRET.startsWith('replace_')) {
  throw new Error('Set SESSION_SECRET to a random value of at least 32 characters in backend/.env.');
}

// Periodic cleanup of old OTP records from persistent store (every 2 minutes)
const cleanupTimer = setInterval(() => {
  userService.cleanupExpiredOtps().catch(error => {
    console.error('OTP cleanup failed:', error.code || error.name);
  });
}, 2 * 60 * 1000);
if (cleanupTimer.unref) cleanupTimer.unref();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Generate a cryptographically secure 6-digit OTP string
 */
function generateSecureOTP() {
  return crypto.randomInt(100000, 1000000).toString();
}

/**
 * Hash an OTP with a target-specific salt
 */
function hashOtp(otp, salt) {
  return crypto.createHmac('sha256', SESSION_SECRET).update(`${otp}:${salt}`).digest('hex');
}

/**
 * Format and normalize Indian and international phone numbers
 * e.g., "9876543210" -> "+919876543210"
 */
function normalizeMobile(mobile) {
  if (!mobile) return '';
  let clean = String(mobile).replace(/[^\d+]/g, '');
  if (clean.startsWith('+')) return clean;
  if (clean.startsWith('91') && clean.length === 12) return `+${clean}`;
  if (clean.length === 10) return `+91${clean}`;
  return `+${clean}`;
}

/**
 * Mask mobile numbers for secure UI display
 * e.g., "+919876543210" -> "******3210"
 */
function maskMobile(mobile) {
  const clean = String(mobile).replace(/\D/g, '');
  return clean.length >= 4 ? '******' + clean.slice(-4) : '******';
}

/**
 * Mask email addresses for secure UI display
 * e.g., "dhananjay@example.com" -> "d***@example.com"
 */
function maskEmail(email) {
  if (!email || !email.includes('@')) return 'd***@domain.com';
  const [user, domain] = email.trim().toLowerCase().split('@');
  return (user.length <= 1 ? user : user.charAt(0)) + '***@' + domain;
}

/**
 * Check if SMS provider credentials (Twilio) are configured
 */
function isSmsConfigured() {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const verifySid = process.env.TWILIO_VERIFY_SERVICE_SID;
  const phone = process.env.TWILIO_PHONE_NUMBER;
  return Boolean(sid && token && (verifySid || phone));
}

/**
 * Send real SMS OTP via Twilio Verify Service or Twilio SMS API
 */
async function sendSmsViaTwilio(mobile, otp) {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const verifyServiceSid = process.env.TWILIO_VERIFY_SERVICE_SID;
  const fromPhone = process.env.TWILIO_PHONE_NUMBER;

  if (!isSmsConfigured()) {
    const error = new Error('OTP service is not configured. Please add your Twilio credentials in backend/.env.');
    error.status = 503;
    error.code = 'OTP_PROVIDER_NOT_CONFIGURED';
    throw error;
  }

  // 1. If Twilio Verify Service is configured, dispatch via Twilio Verify
  if (verifyServiceSid) {
    let twilioClient = null;
    try {
      twilioClient = require('twilio')(accountSid, authToken);
    } catch {}

    if (twilioClient) {
      const verification = await twilioClient.verify.v2
        .services(verifyServiceSid)
        .verifications.create({ to: mobile, channel: 'sms' });
      return { success: true, sid: verification.sid, verifyService: true };
    } else {
      // Direct REST API to Twilio Verify endpoint
      const twilioUrl = `https://verify.twilio.com/v2/Services/${verifyServiceSid}/Verifications`;
      const authHeader = 'Basic ' + Buffer.from(`${accountSid}:${authToken}`).toString('base64');
      const bodyParams = new URLSearchParams({ To: mobile, Channel: 'sms' });

      const response = await fetch(twilioUrl, {
        method: 'POST',
        headers: { 'Authorization': authHeader, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: bodyParams.toString()
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message || `Twilio error ${response.status}`);
      }
      return { success: true, sid: data.sid, verifyService: true };
    }
  }

  // 2. If Twilio Phone Number is configured, dispatch custom SMS
  if (fromPhone) {
    let twilioClient = null;
    try {
      twilioClient = require('twilio')(accountSid, authToken);
    } catch {}

    const messageBody = `Your Habit Tracker verification code is: ${otp}. Valid for 5 minutes. Build better habits!`;

    if (twilioClient) {
      const message = await twilioClient.messages.create({
        body: messageBody,
        from: fromPhone,
        to: mobile
      });
      return { success: true, sid: message.sid, verifyService: false };
    } else {
      const twilioUrl = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`;
      const authHeader = 'Basic ' + Buffer.from(`${accountSid}:${authToken}`).toString('base64');
      const bodyParams = new URLSearchParams({ To: mobile, From: fromPhone, Body: messageBody });

      const response = await fetch(twilioUrl, {
        method: 'POST',
        headers: { 'Authorization': authHeader, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: bodyParams.toString()
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message || `Twilio SMS error ${response.status}`);
      }
      return { success: true, sid: data.sid, verifyService: false };
    }
  }
}

/**
 * Request and dispatch a real OTP
 */
async function requestOtp({ method = 'email', mobile, email, name = '', age = null, type = 'signup', userId = null, passwordHash = null }) {
  const normalizedMethod = method === 'mobile' ? 'mobile' : 'email';
  let target = '';
  let masked = '';
  const cleanName = name ? String(name).trim() : '';
  const cleanEmail = email ? String(email).trim().toLowerCase() : '';
  const cleanMobile = mobile ? normalizeMobile(mobile) : '';
  const parsedAge = (age !== undefined && age !== null && age !== '') ? parseInt(age, 10) : null;

  if (type === 'signup') {
    if (!cleanName || cleanName.length < 2) {
      const err = new Error('Please enter your full name (at least 2 characters).');
      err.status = 400;
      throw err;
    }
    if (parsedAge !== null && (!Number.isInteger(parsedAge) || parsedAge < 1 || parsedAge > 120)) {
      const err = new Error('Please enter a valid age between 1 and 120.');
      err.status = 400;
      throw err;
    }
  }

  if (normalizedMethod === 'mobile') {
    if (!mobile) {
      const err = new Error('Please enter a valid 10-digit mobile number.');
      err.status = 400;
      throw err;
    }
    target = cleanMobile;
    const digitOnly = target.replace(/\D/g, '');
    if (digitOnly.length < 10) {
      const err = new Error('Please enter a valid 10-digit mobile number.');
      err.status = 400;
      throw err;
    }
    masked = maskMobile(target);

    if (!isSmsConfigured()) {
      const err = new Error('SMS service is not configured. Please add your Twilio credentials in backend/.env.');
      err.status = 503;
      err.code = 'OTP_PROVIDER_NOT_CONFIGURED';
      throw err;
    }
  } else {
    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
      const err = new Error('Please enter a valid email address.');
      err.status = 400;
      throw err;
    }
    if (mobile) {
      const digitOnly = cleanMobile.replace(/\D/g, '');
      if (digitOnly.length < 10) {
        const err = new Error('Please enter a valid 10-digit mobile number.');
        err.status = 400;
        throw err;
      }
    }
    target = cleanEmail;
    masked = maskEmail(target);

    if (!isEmailConfigured()) {
      const err = new Error('Email OTP service is not configured. Please add your SMTP settings or Resend API key in backend/.env.');
      err.status = 503;
      err.code = 'OTP_PROVIDER_NOT_CONFIGURED';
      throw err;
    }
  }

  // Prevent cross-account conflicts before sending OTP
  if (cleanEmail && cleanMobile) {
    const byEmail = await userService.findUserByEmail(cleanEmail);
    const byMobile = await userService.findUserByMobile(cleanMobile);
    if (byEmail && byMobile && byEmail.id !== byMobile.id) {
      const err = new Error('Email or mobile number is already registered to another account.');
      err.status = 409;
      err.code = 'DUPLICATE_USER_CONFLICT';
      throw err;
    }
  }

  // Claim the resend cooldown atomically so multiple Render instances cannot race.
  const now = Date.now();
  const cooldown = await userService.claimOtpCooldown(target, RESEND_COOLDOWN_MS);
  if (!cooldown.allowed) {
    const remainingSeconds = cooldown.retryAfterSeconds;
    const err = new Error(`Please wait ${remainingSeconds}s before requesting a new OTP.`);
    err.status = 429;
    err.code = 'OTP_COOLDOWN';
    err.retryAfterSeconds = remainingSeconds;
    throw err;
  }

  // Generate real cryptographic 6-digit OTP
  const rawOtp = generateSecureOTP();
  const salt = crypto.randomBytes(16).toString('hex');
  const hashedOtp = hashOtp(rawOtp, salt);

  // Send real OTP via provider
  let dispatchResult = null;
  try {
    if (normalizedMethod === 'mobile') {
      dispatchResult = await sendSmsViaTwilio(target, rawOtp);
    } else {
      dispatchResult = await sendEmailOtp(target, rawOtp, cleanName, OTP_EXPIRY_MS);
    }

    await userService.saveOtpRecord(target, {
      target,
      hashedOtp,
      salt,
      expiresAt: now + OTP_EXPIRY_MS,
      attempts: 0,
      lastSentAt: now,
      verified: false,
      verifiedAt: null,
      method: normalizedMethod,
      name: cleanName,
      age: parsedAge,
      email: cleanEmail,
      mobile: cleanMobile,
      type,
      userId,
      passwordHash,
      verifyService: Boolean(dispatchResult && dispatchResult.verifyService)
    });
  } catch (error) {
    await userService.releaseOtpCooldown(target).catch(() => {});
    throw error;
  }

  return {
    success: true,
    message: normalizedMethod === 'email'
      ? 'OTP sent to your email address.'
      : 'OTP sent successfully.',
    maskedTarget: masked,
    method: normalizedMethod,
    resendCooldownSeconds: Math.round(RESEND_COOLDOWN_MS / 1000),
    expiresInSeconds: Math.round(OTP_EXPIRY_MS / 1000)
  };
}

/**
 * Resend OTP using existing registration context or provided fields
 */
async function resendOtp({ method = 'email', mobile, email, name = '', age = null, type = 'signup', userId = null }) {
  const normalizedMethod = method === 'mobile' ? 'mobile' : 'email';
  const target = normalizedMethod === 'mobile'
    ? normalizeMobile(mobile)
    : (email ? String(email).trim().toLowerCase() : '');

  const existing = target ? await userService.getOtpRecord(target) : null;
  const challengeType = existing ? existing.type : type;
  const result = await requestOtp({
    method: normalizedMethod,
    mobile: mobile || (existing && existing.mobile) || '',
    email: email || (existing && existing.email) || '',
    name: name || (existing && existing.name) || '',
    age: age !== null && age !== undefined ? age : (existing ? existing.age : null),
    type: challengeType || 'signup',
    userId: (existing && existing.userId) || userId || null,
    passwordHash: (existing && existing.passwordHash) || null
  });

  return {
    ...result,
    message: normalizedMethod === 'email'
      ? 'A new OTP has been sent to your email address.'
      : 'A new OTP has been sent.'
  };
}

/**
 * Verify a user-provided 6-digit OTP
 */
async function verifyOtp({ method = 'email', mobile, email, otp, name = '' }) {
  if (!otp || !/^\d{6}$/.test(String(otp).trim())) {
    const err = new Error('Invalid OTP. Please enter a 6-digit numeric code.');
    err.status = 400;
    throw err;
  }

  const normalizedMethod = method === 'mobile' ? 'mobile' : 'email';
  const target = normalizedMethod === 'mobile'
    ? normalizeMobile(mobile)
    : (email || '').trim().toLowerCase();

  if (!target) {
    const err = new Error(normalizedMethod === 'email' ? 'Email address is required.' : 'Mobile number is required.');
    err.status = 400;
    throw err;
  }

  const record = await userService.getOtpRecord(target);
  if (record && record.type === 'password_reset') {
    const err = new Error('Use the password reset endpoint to verify this code.');
    err.status = 400;
    err.code = 'PASSWORD_RESET_VERIFICATION_REQUIRED';
    throw err;
  }
  if (record && record.type === 'email_change') {
    const err = new Error('Use the authenticated email change verification endpoint for this code.');
    err.status = 400;
    err.code = 'EMAIL_CHANGE_VERIFICATION_REQUIRED';
    throw err;
  }

  if (record && Date.now() > record.expiresAt) {
    const err = new Error('OTP expired. Please request a new OTP.');
    err.status = 410;
    err.code = 'OTP_EXPIRED';
    throw err;
  }
  if (record && record.verified) {
    const err = new Error('This OTP has already been used. Please request a new OTP.');
    err.status = 410;
    err.code = 'OTP_ALREADY_USED';
    throw err;
  }
  if (record && record.attempts >= MAX_ATTEMPTS) {
    const err = new Error('Too many failed attempts. Please request a new OTP.');
    err.status = 429;
    err.code = 'OTP_MAX_ATTEMPTS';
    throw err;
  }

  // If using Twilio Verify Service directly
  if (normalizedMethod === 'mobile' && record && record.verifyService) {
    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;
    const verifyServiceSid = process.env.TWILIO_VERIFY_SERVICE_SID;

    let twilioClient = null;
    try {
      twilioClient = require('twilio')(accountSid, authToken);
    } catch {}

    let verifyStatus = 'pending';
    if (twilioClient) {
      const check = await twilioClient.verify.v2
        .services(verifyServiceSid)
        .verificationChecks.create({ to: target, code: String(otp).trim() });
      verifyStatus = check.status;
    } else {
      const twilioUrl = `https://verify.twilio.com/v2/Services/${verifyServiceSid}/VerificationCheck`;
      const authHeader = 'Basic ' + Buffer.from(`${accountSid}:${authToken}`).toString('base64');
      const bodyParams = new URLSearchParams({ To: target, Code: String(otp).trim() });

      const response = await fetch(twilioUrl, {
        method: 'POST',
        headers: { 'Authorization': authHeader, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: bodyParams.toString()
      });
      const data = await response.json();
      verifyStatus = data.status;
    }

    if (verifyStatus !== 'approved') {
      const attempts = await userService.recordFailedOtpAttempt(target, MAX_ATTEMPTS);
      if (attempts === null) {
        const err = new Error('OTP expired, already used, or maximum attempts reached. Please request a new OTP.');
        err.status = 410;
        err.code = 'OTP_UNAVAILABLE';
        throw err;
      }
      const err = new Error('Invalid OTP. Please check the code and try again.');
      err.status = 400;
      err.code = attempts >= MAX_ATTEMPTS ? 'OTP_MAX_ATTEMPTS' : 'INVALID_OTP';
      if (attempts >= MAX_ATTEMPTS) {
        err.status = 429;
        err.message = 'Too many failed attempts. Please request a new OTP.';
      } else {
        err.message = `Invalid OTP. ${MAX_ATTEMPTS - attempts} attempt${MAX_ATTEMPTS - attempts === 1 ? '' : 's'} remaining.`;
      }
      throw err;
    }

    const savedRecord = await userService.markOtpVerified(target, MAX_ATTEMPTS);
    if (!savedRecord) {
      const err = new Error('OTP expired or already used. Please request a new OTP.');
      err.status = 410;
      err.code = 'OTP_ALREADY_USED';
      throw err;
    }

    const finalName = name || savedRecord.name || (email ? email.split('@')[0] : 'Habit Tracker Member');
    const finalEmail = savedRecord.email || email || '';
    const finalMobile = savedRecord.mobile || (normalizedMethod === 'mobile' ? target : (mobile || ''));
    const finalAge = savedRecord.age || null;

    const persistedUser = await userService.createOrUpdateUser({
      name: finalName,
      age: finalAge,
      email: finalEmail,
      mobile: finalMobile,
      emailVerified: normalizedMethod === 'email',
      verifiedMethod: normalizedMethod,
      verifiedTarget: target,
      passwordHash: savedRecord.passwordHash
    });

    const userProfile = {
      id: persistedUser.id,
      name: persistedUser.name,
      age: persistedUser.age,
      email: persistedUser.email,
      mobile: persistedUser.mobile,
      role: persistedUser.role || 'user',
      verifiedMethod: normalizedMethod,
      authenticatedAt: new Date().toISOString()
    };

    const sessionToken = await generateSessionToken(userProfile);
    return {
      success: true,
      authenticated: true,
      message: 'OTP verified successfully!',
      token: sessionToken,
      user: userProfile
    };
  }

  // Verify hashed OTP under a database row lock and atomically consume it.
  const consumed = await userService.verifyAndConsumeOtp(target, otp, hashOtp, MAX_ATTEMPTS);
  if (consumed.error) throw consumed.error;
  const savedRecord = consumed.record;

  const finalName = name || savedRecord.name || (email ? email.split('@')[0] : 'Habit Tracker Member');
  const finalEmail = savedRecord.email || email || '';
  const finalMobile = savedRecord.mobile || mobile || '';
  const finalAge = savedRecord.age || null;

  const persistedUser = await userService.createOrUpdateUser({
    name: finalName,
    age: finalAge,
    email: finalEmail,
    mobile: finalMobile,
    emailVerified: normalizedMethod === 'email',
    verifiedMethod: normalizedMethod,
    verifiedTarget: target,
    passwordHash: savedRecord.passwordHash
  });

  const userProfile = {
    id: persistedUser.id,
    name: persistedUser.name,
    age: persistedUser.age,
    email: persistedUser.email,
    mobile: persistedUser.mobile,
    role: persistedUser.role || 'user',
    verifiedMethod: normalizedMethod,
    authenticatedAt: new Date().toISOString()
  };

  const sessionToken = await generateSessionToken(userProfile);

  return {
    success: true,
    authenticated: true,
    message: 'OTP verified successfully!',
    token: sessionToken,
    user: userProfile
  };
}

async function resetPasswordWithOtp({ email, otp, passwordHash }) {
  const target = email ? String(email).trim().toLowerCase() : '';
  if (!EMAIL_REGEX.test(target)) {
    const err = new Error('Please enter a valid email address.');
    err.status = 400;
    err.code = 'INVALID_EMAIL';
    throw err;
  }
  if (!otp || !/^\d{6}$/.test(String(otp).trim())) {
    const err = new Error('Enter the 6-digit code sent to your email.');
    err.status = 400;
    err.code = 'INVALID_OTP';
    throw err;
  }
  const result = await userService.resetPasswordWithOtp({
    target,
    otp: String(otp).trim(),
    passwordHash,
    hashOtp,
    maxAttempts: MAX_ATTEMPTS
  });
  if (result.error) throw result.error;
  return result;
}

async function verifyEmailChangeOtp({ email, otp, userId }) {
  const cleanEmail = email ? String(email).trim().toLowerCase() : '';
  if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
    const err = new Error('Please enter a valid email address.');
    err.status = 400;
    err.code = 'INVALID_EMAIL';
    throw err;
  }
  if (!otp || !/^\d{6}$/.test(String(otp).trim())) {
    const err = new Error('Invalid OTP. Please enter the 6-digit numeric code.');
    err.status = 400;
    err.code = 'INVALID_OTP';
    throw err;
  }
  const result = await userService.verifyAndConsumeOtp(cleanEmail, String(otp).trim(), hashOtp, MAX_ATTEMPTS, userId);
  if (result.error) throw result.error;
  return userService.getUserProfile(userId);
}

/**
 * Generate a signed session JWT token
 */
async function generateSessionToken(user) {
  const sessionId = crypto.randomUUID();
  const issuedAt = Math.floor(Date.now() / 1000);
  const expiresAt = issuedAt + (30 * 24 * 60 * 60);
  const payload = {
    jti: sessionId,
    id: user.id,
    email: user.email,
    mobile: user.mobile,
    name: user.name,
    age: user.age,
    role: user.role || 'user',
    iat: issuedAt,
    exp: expiresAt
  };

  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`${header}.${encodedPayload}`)
    .digest('base64url');

  const token = `${header}.${encodedPayload}.${signature}`;
  await userService.createSession({
    sessionId,
    userId: user.id,
    role: user.role || 'user',
    expiresAt: new Date(expiresAt * 1000)
  });
  return token;
}

/**
 * Verify session JWT token
 */
function verifySessionToken(token) {
  try {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const [header, payload, signature] = parts;
    const expectedSignature = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(`${header}.${payload}`)
      .digest('base64url');

    const actualSignature = Buffer.from(signature);
    const expectedSignatureBytes = Buffer.from(expectedSignature);
    if (actualSignature.length !== expectedSignatureBytes.length ||
        !crypto.timingSafeEqual(actualSignature, expectedSignatureBytes)) return null;

    const decodedPayload = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!Number.isFinite(decodedPayload.exp) || decodedPayload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return decodedPayload;
  } catch {
    return null;
  }
}

module.exports = {
  requestOtp,
  resendOtp,
  verifyOtp,
  resetPasswordWithOtp,
  verifyEmailChangeOtp,
  generateSessionToken,
  verifySessionToken,
  normalizeMobile,
  maskMobile,
  maskEmail,
  isSmsConfigured,
  isEmailConfigured
};
