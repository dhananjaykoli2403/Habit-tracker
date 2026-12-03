const assert = require('assert/strict');
const crypto = require('crypto');
const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '..', 'backend', '.env') });

const records = new Map();
const cooldowns = new Map();
const capturedCodes = new Map();
const createdUsers = [];
const createdSessions = [];
let currentTime = Date.now();
Date.now = () => currentTime;

const emailService = require('../backend/services/emailService');
emailService.isEmailConfigured = () => true;
emailService.sendEmailOtp = async (email, otp) => {
  capturedCodes.set(email, otp);
  return { success: true };
};

const userServicePath = require.resolve('../backend/services/userService');
const userService = {
  async claimOtpCooldown(target, cooldownMs) {
    const lastSentAt = cooldowns.get(target);
    if (lastSentAt !== undefined && lastSentAt > currentTime - cooldownMs) {
      return { allowed: false, retryAfterSeconds: Math.ceil((cooldownMs - (currentTime - lastSentAt)) / 1000) };
    }
    cooldowns.set(target, currentTime);
    return { allowed: true, lastSentAt: currentTime };
  },
  async releaseOtpCooldown(target) { cooldowns.delete(target); },
  async saveOtpRecord(target, record) { records.set(target, { ...record }); },
  async getOtpRecord(target) {
    const record = records.get(target);
    return record ? { ...record } : null;
  },
  async verifyAndConsumeOtp(target, otp, hashOtp, maxAttempts) {
    const record = records.get(target);
    if (!record) return { error: Object.assign(new Error('OTP not found.'), { status: 410, code: 'OTP_NOT_FOUND' }) };
    if (currentTime > record.expiresAt) return { error: Object.assign(new Error('OTP expired.'), { status: 410, code: 'OTP_EXPIRED' }) };
    if (record.verified) return { error: Object.assign(new Error('OTP already used.'), { status: 410, code: 'OTP_ALREADY_USED' }) };
    if (record.attempts >= maxAttempts) return { error: Object.assign(new Error('Too many attempts.'), { status: 429, code: 'OTP_MAX_ATTEMPTS' }) };
    const expected = Buffer.from(record.hashedOtp, 'hex');
    const actual = Buffer.from(hashOtp(String(otp).trim(), record.salt), 'hex');
    if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) {
      record.attempts += 1;
      return { error: Object.assign(new Error('Invalid OTP.'), { status: 400, code: 'INVALID_OTP' }) };
    }
    record.verified = true;
    return { record: { ...record } };
  },
  async createOrUpdateUser(user) {
    const persisted = { ...user, id: crypto.randomUUID(), role: 'user' };
    createdUsers.push(persisted);
    return persisted;
  },
  async createSession(session) { createdSessions.push(session); }
};
require.cache[userServicePath] = {
  id: userServicePath,
  filename: userServicePath,
  loaded: true,
  exports: userService,
  children: [],
  paths: module.paths
};

const otpService = require('../backend/services/otpService');

async function request(email) {
  return otpService.requestOtp({ email, name: 'OTP Test', type: 'signup' });
}

async function main() {
  try {
    const signupEmail = 'signup@example.invalid';
    const issuedAt = currentTime;
    await request(signupEmail);
    const signupRecord = records.get(signupEmail);
    const signupCode = capturedCodes.get(signupEmail);
    assert.match(signupCode, /^\d{6}$/);
    assert.notEqual(signupRecord.hashedOtp, signupCode);
    assert.equal(signupRecord.expiresAt - issuedAt, 5 * 60 * 1000);
    assert.equal(createdUsers.length, 0, 'registration must wait until a correct OTP is verified');

    const incorrectCode = signupCode === '000000' ? '000001' : '000000';
    await assert.rejects(
      otpService.verifyOtp({ email: signupEmail, otp: incorrectCode }),
      error => error.code === 'INVALID_OTP'
    );
    assert.equal(records.get(signupEmail).attempts, 1);

    const resendEmail = 'resend@example.invalid';
    await request(resendEmail);
    await assert.rejects(
      otpService.resendOtp({ email: resendEmail }),
      error => error.code === 'OTP_COOLDOWN'
    );
    currentTime += 31_000;
    const resent = await otpService.resendOtp({ email: resendEmail });
    assert.equal(resent.success, true);

    const expiredEmail = 'expired@example.invalid';
    await request(expiredEmail);
    records.get(expiredEmail).expiresAt = currentTime - 1;
    await assert.rejects(
      otpService.verifyOtp({ email: expiredEmail, otp: capturedCodes.get(expiredEmail) }),
      error => error.code === 'OTP_EXPIRED'
    );

    const verified = await otpService.verifyOtp({ email: signupEmail, otp: signupCode });
    assert.equal(verified.success, true);
    assert.equal(verified.authenticated, true);
    assert.equal(createdUsers.length, 1);
    assert.equal(createdSessions.length, 1);
    console.log('OTP flow check passed: secure 6-digit code, 5-minute expiry, incorrect/expired rejection, resend cooldown, and registration only after correct verification.');
  } finally {
    emailService.closeEmailTransport();
  }
}

main().catch(error => {
  console.error(`OTP flow check failed: ${error.code || error.name || 'ERROR'}`);
  process.exitCode = 1;
});
