const crypto = require('crypto');
const db = require('../config/database');
const appError = require('../utils/appError');

function mapOtp(row) {
  if (!row) return null;
  const context = row.context || {};
  return {
    target: row.target,
    hashedOtp: row.otp_hash,
    salt: row.salt,
    expiresAt: new Date(row.expires_at).getTime(),
    attempts: Number(row.attempts),
    lastSentAt: new Date(row.last_sent_at).getTime(),
    verified: Boolean(row.verified_at),
    verifiedAt: row.verified_at,
    method: row.method,
    type: row.challenge_type,
    verifyService: row.provider === 'twilio_verify',
    name: context.name || '',
    age: context.age ?? null,
    email: context.email || '',
    mobile: context.mobile || '',
    userId: context.userId || null,
    passwordHash: context.passwordHash || null
  };
}

async function getOtpRecord(target) {
  if (!target) return null;
  const result = await db.query('SELECT * FROM otp_challenges WHERE target = $1 LIMIT 1', [target]);
  return mapOtp(result.rows[0]);
}

async function saveOtpRecord(target, record) {
  if (!target || !record) return;
  const id = crypto.randomUUID();
  const context = {
    name: record.name || '', age: record.age ?? null, email: record.email || '',
    mobile: record.mobile || '', userId: record.userId || null,
    passwordHash: record.passwordHash || null
  };
  const result = await db.query(
    `INSERT INTO otp_challenges
       (id, target, method, otp_hash, salt, expires_at, attempts, last_sent_at, verified_at, challenge_type, context, provider)
     VALUES ($1, $2, $3, $4, $5, to_timestamp($6 / 1000.0), $7, to_timestamp($8 / 1000.0), $9, $10, $11::jsonb, $12)
     ON CONFLICT (target) DO UPDATE SET
       id = EXCLUDED.id, method = EXCLUDED.method, otp_hash = EXCLUDED.otp_hash, salt = EXCLUDED.salt,
       expires_at = EXCLUDED.expires_at, attempts = EXCLUDED.attempts, last_sent_at = EXCLUDED.last_sent_at,
       verified_at = EXCLUDED.verified_at, challenge_type = EXCLUDED.challenge_type,
       context = EXCLUDED.context, provider = EXCLUDED.provider
     RETURNING *`,
    [id, target, record.method, record.hashedOtp, record.salt, record.expiresAt,
      record.attempts || 0, record.lastSentAt || Date.now(), record.verifiedAt || null,
      record.type || 'signup', JSON.stringify(context), record.verifyService ? 'twilio_verify' : 'custom']
  );
  return mapOtp(result.rows[0]);
}

async function verifyAndConsumeOtp(target, otp, hashOtp, maxAttempts, emailChangeUserId = null) {
  try {
    return await db.withTransaction(async client => {
    const result = await client.query('SELECT * FROM otp_challenges WHERE target = $1 FOR UPDATE', [target]);
    const record = mapOtp(result.rows[0]);
    if (!record) return { error: appError('OTP not found or expired. Please request a new OTP.', 410, 'OTP_NOT_FOUND') };
    if (emailChangeUserId && (record.type !== 'email_change' || record.userId !== emailChangeUserId)) {
      return { error: appError('Email verification challenge does not match this account.', 403, 'EMAIL_CHALLENGE_MISMATCH') };
    }
    if (record.verified) return { error: appError('This OTP has already been used. Please request a new OTP.', 410, 'OTP_ALREADY_USED') };
    if (Date.now() > record.expiresAt) return { error: appError('OTP expired. Please request a new OTP.', 410, 'OTP_EXPIRED') };
    if (record.attempts >= maxAttempts) return { error: appError('Too many failed attempts. Please request a new OTP.', 429, 'OTP_MAX_ATTEMPTS') };
    const actualHash = Buffer.from(hashOtp(String(otp).trim(), record.salt), 'hex');
    const expectedHash = Buffer.from(record.hashedOtp, 'hex');
    const valid = actualHash.length === expectedHash.length && crypto.timingSafeEqual(actualHash, expectedHash);
    if (!valid) {
      record.attempts += 1;
      await client.query('UPDATE otp_challenges SET attempts = $2 WHERE target = $1', [target, record.attempts]);
      const remaining = maxAttempts - record.attempts;
      return { error: appError(remaining > 0 ? `Invalid OTP. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.` : 'Too many failed attempts. Please request a new OTP.', remaining > 0 ? 400 : 429, remaining > 0 ? 'INVALID_OTP' : 'OTP_MAX_ATTEMPTS') };
    }
    if (emailChangeUserId) {
      const updatedUser = await client.query(
        `UPDATE users SET email = $2, email_verified = TRUE, updated_at = NOW()
         WHERE id = $1 AND account_status = 'active' RETURNING id`,
        [emailChangeUserId, target]
      );
      if (!updatedUser.rowCount) return { error: appError('Account was not found.', 404, 'USER_NOT_FOUND') };
    }
    await client.query("UPDATE otp_challenges SET verified_at = NOW(), context = context - 'passwordHash' WHERE target = $1", [target]);
    record.verified = true;
    record.verifiedAt = new Date().toISOString();
    return { record };
    });
  } catch (error) {
    if (emailChangeUserId && error.code === '23505') {
      throw appError('This email address is already associated with another account.', 409, 'EMAIL_ALREADY_IN_USE');
    }
    throw error;
  }
}

async function resetPasswordWithOtp({ target, otp, passwordHash, hashOtp, maxAttempts }) {
  return db.withTransaction(async client => {
    const result = await client.query('SELECT * FROM otp_challenges WHERE target = $1 FOR UPDATE', [target]);
    const record = mapOtp(result.rows[0]);
    if (!record || record.type !== 'password_reset' || record.method !== 'email') {
      return { error: appError('The reset code is invalid or expired. Request a new code.', 400, 'RESET_OTP_INVALID') };
    }
    if (record.verified) {
      return { error: appError('This reset code has already been used. Request a new code.', 410, 'OTP_ALREADY_USED') };
    }
    if (Date.now() > record.expiresAt) {
      return { error: appError('The reset code has expired. Request a new code.', 410, 'OTP_EXPIRED') };
    }
    if (record.attempts >= maxAttempts) {
      return { error: appError('Too many incorrect codes. Request a new code.', 429, 'OTP_MAX_ATTEMPTS') };
    }

    const actualHash = Buffer.from(hashOtp(String(otp).trim(), record.salt), 'hex');
    const expectedHash = Buffer.from(record.hashedOtp, 'hex');
    const valid = actualHash.length === expectedHash.length && crypto.timingSafeEqual(actualHash, expectedHash);
    if (!valid) {
      record.attempts += 1;
      await client.query('UPDATE otp_challenges SET attempts = $2 WHERE target = $1', [target, record.attempts]);
      const remaining = maxAttempts - record.attempts;
      return {
        error: appError(
          remaining > 0 ? `Incorrect code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.` : 'Too many incorrect codes. Request a new code.',
          remaining > 0 ? 400 : 429,
          remaining > 0 ? 'INVALID_OTP' : 'OTP_MAX_ATTEMPTS'
        )
      };
    }

    const updated = await client.query(
      `UPDATE users SET password_hash = $3, email_verified = TRUE, updated_at = NOW()
       WHERE id = $1 AND lower(email) = $2 AND account_status = 'active' RETURNING id`,
      [record.userId, target, passwordHash]
    );
    if (!updated.rowCount) {
      return { error: appError('The reset code is invalid or expired. Request a new code.', 400, 'RESET_OTP_INVALID') };
    }
    const userId = updated.rows[0].id;
    await client.query("UPDATE otp_challenges SET verified_at = NOW(), context = context - 'passwordHash' WHERE target = $1", [target]);
    await client.query(
      'UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
      [userId]
    );
    return { userId };
  });
}

async function markOtpVerified(target, maxAttempts = 5) {
  const result = await db.query(
    `UPDATE otp_challenges SET verified_at = NOW()
     WHERE target = $1 AND verified_at IS NULL AND expires_at > NOW() AND attempts < $2
     RETURNING *`,
    [target, maxAttempts]
  );
  if (!result.rowCount) return null;
  return mapOtp(result.rows[0]);
}

async function recordFailedOtpAttempt(target, maxAttempts = 5) {
  const result = await db.query(
    `UPDATE otp_challenges SET attempts = attempts + 1
     WHERE target = $1 AND verified_at IS NULL AND expires_at > NOW() AND attempts < $2
     RETURNING attempts`,
    [target, maxAttempts]
  );
  return result.rowCount ? Number(result.rows[0].attempts) : null;
}

async function deleteOtpRecord(target) {
  if (!target) return;
  await db.query('DELETE FROM otp_challenges WHERE target = $1', [target]);
}

async function cleanupExpiredOtps(retentionMs = 24 * 60 * 60 * 1000) {
  await db.query('DELETE FROM otp_challenges WHERE expires_at < NOW() - ($1 * INTERVAL \'1 millisecond\')', [retentionMs]);
  await db.query('DELETE FROM otp_cooldowns WHERE last_sent_at < NOW() - INTERVAL \'1 day\'');
  await db.query('DELETE FROM rate_limit_buckets WHERE updated_at < NOW() - INTERVAL \'1 day\'');
  await db.query('DELETE FROM user_sessions WHERE expires_at < NOW() - INTERVAL \'1 day\' OR revoked_at < NOW() - INTERVAL \'1 day\'');
}

async function claimOtpCooldown(target, cooldownMs) {
  const result = await db.query(
    `INSERT INTO otp_cooldowns (target, last_sent_at) VALUES ($1, NOW())
     ON CONFLICT (target) DO UPDATE SET last_sent_at = NOW()
       WHERE otp_cooldowns.last_sent_at <= NOW() - ($2 * INTERVAL '1 millisecond')
     RETURNING last_sent_at`,
    [target, cooldownMs]
  );
  if (result.rowCount) return { allowed: true, lastSentAt: new Date(result.rows[0].last_sent_at).getTime() };
  const current = await db.query('SELECT last_sent_at FROM otp_cooldowns WHERE target = $1', [target]);
  const lastSentAt = new Date(current.rows[0].last_sent_at).getTime();
  return { allowed: false, lastSentAt, retryAfterSeconds: Math.max(1, Math.ceil((cooldownMs - (Date.now() - lastSentAt)) / 1000)) };
}

async function releaseOtpCooldown(target) {
  await db.query('DELETE FROM otp_cooldowns WHERE target = $1', [target]);
}

async function createSession({ sessionId, userId, role, expiresAt }) {
  await db.query(
    `INSERT INTO user_sessions (session_id, user_id, role, expires_at)
     VALUES ($1::uuid, $2, $3, $4)`,
    [sessionId, role === 'owner' ? null : userId, role, expiresAt]
  );
}

async function isSessionActive({ sessionId, userId, role }) {
  const result = await db.query(
    `UPDATE user_sessions s SET last_seen_at = NOW()
     WHERE s.session_id = $1::uuid AND s.role = $3 AND s.revoked_at IS NULL AND s.expires_at > NOW()
       AND ((s.role = 'owner' AND s.user_id IS NULL)
         OR (s.role = 'user' AND s.user_id = $2 AND EXISTS (
           SELECT 1 FROM users u WHERE u.id = s.user_id AND u.account_status = 'active'
         )))
     RETURNING s.session_id`,
    [sessionId, userId, role]
  );
  return result.rowCount > 0;
}

async function revokeSession(sessionId, userId, role) {
  const result = await db.query(
    `UPDATE user_sessions SET revoked_at = NOW()
     WHERE session_id = $1::uuid AND revoked_at IS NULL AND role = $3
       AND (($3 = 'owner' AND user_id IS NULL) OR ($3 = 'user' AND user_id = $2))
     RETURNING session_id`,
    [sessionId, userId, role]
  );
  return result.rowCount > 0;
}

async function consumeRateLimit(key, maxRequests, windowMs) {
  const bucketKey = crypto.createHash('sha256').update(String(key)).digest('hex');
  const result = await db.query(
    `INSERT INTO rate_limit_buckets (bucket_key, window_started_at, request_count)
     VALUES ($1, NOW(), 1)
     ON CONFLICT (bucket_key) DO UPDATE SET
       window_started_at = CASE WHEN rate_limit_buckets.window_started_at <= NOW() - ($3 * INTERVAL '1 millisecond') THEN NOW() ELSE rate_limit_buckets.window_started_at END,
       request_count = CASE WHEN rate_limit_buckets.window_started_at <= NOW() - ($3 * INTERVAL '1 millisecond') THEN 1 ELSE rate_limit_buckets.request_count + 1 END,
       updated_at = NOW()
     RETURNING window_started_at, request_count`,
    [bucketKey, maxRequests, windowMs]
  );
  const row = result.rows[0];
  const allowed = Number(row.request_count) <= maxRequests;
  const retryAfterSeconds = Math.max(1, Math.ceil((windowMs - (Date.now() - new Date(row.window_started_at).getTime())) / 1000));
  return { allowed, retryAfterSeconds };
}

module.exports = { getOtpRecord, saveOtpRecord, verifyAndConsumeOtp, resetPasswordWithOtp, markOtpVerified, recordFailedOtpAttempt, deleteOtpRecord, cleanupExpiredOtps, claimOtpCooldown, releaseOtpCooldown, createSession, isSessionActive, revokeSession, consumeRateLimit };
