const crypto = require('crypto');
const db = require('../config/database');
const appError = require('../utils/appError');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeMobile(mobile) {
  if (!mobile) return '';
  const clean = String(mobile).replace(/[^\d+]/g, '');
  if (clean.startsWith('+')) return clean;
  if (clean.startsWith('91') && clean.length === 12) return `+${clean}`;
  if (clean.length === 10) return `+91${clean}`;
  return `+${clean}`;
}

function mapUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.full_name,
    age: row.age === null || row.age === undefined ? null : Number(row.age),
    email: row.email || '',
    emailVerified: Boolean(row.email_verified),
    mobile: row.mobile_number || '',
    profilePicture: row.profile_picture_url || null,
    role: row.role || 'user',
    hasPassword: Boolean(row.password_hash),
    accountStatus: row.account_status || 'active',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastLogin: row.last_login
  };
}

async function findUserByMobile(mobile, client = db) {
  const normalized = normalizeMobile(mobile);
  if (!normalized) return null;
  const result = await client.query('SELECT * FROM users WHERE mobile_number = $1 LIMIT 1', [normalized]);
  return mapUser(result.rows[0]);
}

async function findUserByEmail(email, client = db) {
  const normalized = email ? String(email).trim().toLowerCase() : '';
  if (!normalized) return null;
  const result = await client.query('SELECT * FROM users WHERE lower(email) = $1 LIMIT 1', [normalized]);
  return mapUser(result.rows[0]);
}

async function findUserForPasswordAuth(email, client = db) {
  const normalized = email ? String(email).trim().toLowerCase() : '';
  if (!normalized) return null;
  const result = await client.query('SELECT * FROM users WHERE lower(email) = $1 LIMIT 1', [normalized]);
  const row = result.rows[0];
  return row ? { ...mapUser(row), passwordHash: row.password_hash || null } : null;
}

async function findUserForPasswordAuthById(id, client = db) {
  if (!id) return null;
  const result = await client.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [String(id)]);
  const row = result.rows[0];
  return row ? { ...mapUser(row), passwordHash: row.password_hash || null } : null;
}

async function recordSuccessfulLogin(userId) {
  await db.query("UPDATE users SET last_login = NOW(), updated_at = NOW() WHERE id = $1 AND account_status = 'active'", [userId]);
}

async function findUserById(id, client = db) {
  if (!id) return null;
  const result = await client.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [String(id)]);
  return mapUser(result.rows[0]);
}

async function addDefaultHabits(client, userId) {
  const templates = await client.query(
    'SELECT template_key, habit_name, category, frequency, goal FROM habit_templates WHERE enabled = TRUE ORDER BY position, template_key'
  );
  for (const template of templates.rows) {
    await client.query(
      `INSERT INTO habits (id, user_id, habit_name, category, frequency, goal)
       VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (id) DO NOTHING`,
      [`h_${userId}_${template.template_key}`, userId, template.habit_name, template.category, template.frequency, template.goal]
    );
  }
}

async function createOrUpdateUser({ name, age, email, mobile, emailVerified = false, verifiedMethod, verifiedTarget, passwordHash = null }) {
  const cleanName = name ? String(name).trim() : '';
  const cleanEmail = email ? String(email).trim().toLowerCase() : '';
  const normalizedMobile = normalizeMobile(mobile);
  if (!cleanName || cleanName.length < 2 || cleanName.length > 80) {
    throw appError('Full name must be between 2 and 80 characters.', 400, 'INVALID_NAME');
  }
  const cleanVerifiedTarget = verifiedMethod === 'email'
    ? String(verifiedTarget || '').trim().toLowerCase()
    : normalizeMobile(verifiedTarget);
  if ((verifiedMethod !== 'email' && verifiedMethod !== 'mobile')
    || !cleanVerifiedTarget
    || (verifiedMethod === 'email' && cleanEmail !== cleanVerifiedTarget)
    || (verifiedMethod === 'mobile' && normalizedMobile !== cleanVerifiedTarget)) {
    throw appError('Verified sign-in details do not match the submitted account details.', 400, 'VERIFIED_IDENTITY_MISMATCH');
  }
  const parsedAge = age === null || age === undefined || age === '' ? null : Number(age);
  if (parsedAge !== null && (!Number.isInteger(parsedAge) || parsedAge < 1 || parsedAge > 120)) {
    throw appError('Age must be a whole number between 1 and 120.', 400, 'INVALID_AGE');
  }

  try {
    return await db.withTransaction(async client => {
      let byEmail = null;
      let byMobile = null;
      if (cleanEmail) {
        const result = await client.query('SELECT * FROM users WHERE lower(email) = $1 FOR UPDATE', [cleanEmail]);
        byEmail = result.rows[0] || null;
      }
      if (normalizedMobile) {
        const result = await client.query('SELECT * FROM users WHERE mobile_number = $1 FOR UPDATE', [normalizedMobile]);
        byMobile = result.rows[0] || null;
      }
      if (byEmail && byMobile && byEmail.id !== byMobile.id) {
        throw appError('Email or mobile number is already registered to another account.', 409, 'DUPLICATE_USER_CONFLICT');
      }

      const existing = verifiedMethod === 'email' ? byEmail : byMobile;
      const secondaryAccount = verifiedMethod === 'email' ? byMobile : byEmail;
      if (secondaryAccount && (!existing || secondaryAccount.id !== existing.id)) {
        throw appError('Email or mobile number is already registered to another account.', 409, 'DUPLICATE_USER_CONFLICT');
      }
      if (existing && existing.account_status !== 'active') {
        throw appError('This account is unavailable. Contact support for help.', 403, 'ACCOUNT_UNAVAILABLE');
      }
      let row;
      if (existing) {
        const result = await client.query(
          `UPDATE users SET
             full_name = $2,
             age = COALESCE($3, age),
             mobile_number = CASE WHEN $4 = '' THEN mobile_number ELSE $4 END,
             email_verified = email_verified OR $5,
             password_hash = COALESCE($6, password_hash),
             account_status = 'active',
             last_login = NOW(),
             updated_at = NOW()
           WHERE id = $1 RETURNING *`,
          [existing.id, cleanName, parsedAge, normalizedMobile, Boolean(emailVerified), passwordHash]
        );
        row = result.rows[0];
      } else {
        const id = `usr_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}`;
        const result = await client.query(
          `INSERT INTO users (id, full_name, email, email_verified, mobile_number, age, password_hash, last_login)
           VALUES ($1, $2, NULLIF($3, ''), $4, NULLIF($5, ''), $6, $7, NOW()) RETURNING *`,
          [id, cleanName, cleanEmail, Boolean(emailVerified), normalizedMobile, parsedAge, passwordHash]
        );
        row = result.rows[0];
        await client.query('INSERT INTO user_profiles (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING', [id]);
        await addDefaultHabits(client, id);
      }
      return mapUser(row);
    });
  } catch (error) {
    if (error.code === '23505') throw appError('Email or mobile number is already registered to another account.', 409, 'DUPLICATE_USER_CONFLICT');
    throw error;
  }
}

async function createOrLinkGoogleUser({ googleSub, email, name, picture = null }) {
  const subject = typeof googleSub === 'string' ? googleSub.trim() : '';
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const cleanName = typeof name === 'string' ? name.trim().slice(0, 80) : '';
  const profilePicture = typeof picture === 'string' && /^https:\/\//i.test(picture) && picture.length <= 2048
    ? picture
    : null;

  if (!subject || subject.length > 255) throw appError('Google identity is invalid.', 401, 'INVALID_GOOGLE_IDENTITY');
  if (!normalizedEmail || normalizedEmail.length > 254 || !EMAIL_REGEX.test(normalizedEmail)) {
    throw appError('Google did not provide a valid verified email address.', 401, 'INVALID_GOOGLE_EMAIL');
  }
  const fullName = cleanName || normalizedEmail.split('@')[0].slice(0, 80) || 'Habit Tracker Member';

  try {
    return await db.withTransaction(async client => {
      // Serialize attempts for both the provider identity and email. The unique
      // indexes remain the final guard against duplicates across all code paths.
      const lockKeys = [`google-email:${normalizedEmail}`, `google-sub:${subject}`].sort();
      for (const key of lockKeys) {
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [key]);
      }

      const byGoogle = await client.query('SELECT * FROM users WHERE google_sub = $1 FOR UPDATE', [subject]);
      const byEmail = await client.query('SELECT * FROM users WHERE lower(email) = $1 FOR UPDATE', [normalizedEmail]);
      const googleAccount = byGoogle.rows[0] || null;
      const emailAccount = byEmail.rows[0] || null;

      if (googleAccount && emailAccount && googleAccount.id !== emailAccount.id) {
        throw appError('This Google account and email are already associated with different accounts. Contact support for help.', 409, 'GOOGLE_ACCOUNT_CONFLICT');
      }
      const existing = googleAccount || emailAccount;
      if (existing && existing.account_status !== 'active') {
        throw appError('This account is unavailable. Contact support for help.', 403, 'ACCOUNT_UNAVAILABLE');
      }
      if (existing && existing.role === 'owner') {
        throw appError('Owner accounts must use the owner access screen.', 403, 'OWNER_LOGIN_REQUIRED');
      }
      if (emailAccount && emailAccount.google_sub && emailAccount.google_sub !== subject) {
        throw appError('This verified email is already linked to another Google account.', 409, 'GOOGLE_ACCOUNT_CONFLICT');
      }

      let row;
      if (existing) {
        const result = await client.query(
          `UPDATE users SET email = $2, email_verified = TRUE, google_sub = $3,
             last_login = NOW(), updated_at = NOW()
           WHERE id = $1 RETURNING *`,
          [existing.id, normalizedEmail, subject]
        );
        row = result.rows[0];
      } else {
        const id = `usr_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}`;
        const result = await client.query(
          `INSERT INTO users (id, full_name, email, email_verified, google_sub, last_login)
           VALUES ($1, $2, $3, TRUE, $4, NOW()) RETURNING *`,
          [id, fullName, normalizedEmail, subject]
        );
        row = result.rows[0];
        await client.query('INSERT INTO user_profiles (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING', [id]);
        await addDefaultHabits(client, id);
      }

      await client.query(
        `INSERT INTO user_profiles (user_id, profile_picture_url) VALUES ($1, $2)
         ON CONFLICT (user_id) DO UPDATE SET
           profile_picture_url = COALESCE(user_profiles.profile_picture_url, EXCLUDED.profile_picture_url),
           updated_at = NOW()`,
        [row.id, profilePicture]
      );
      const profile = await client.query(
        `SELECT u.*, p.profile_picture_url FROM users u
         LEFT JOIN user_profiles p ON p.user_id = u.id WHERE u.id = $1 LIMIT 1`,
        [row.id]
      );
      return mapUser(profile.rows[0]);
    });
  } catch (error) {
    if (error.code === '23505') {
      throw appError('This Google account or verified email is already associated with another account.', 409, 'GOOGLE_ACCOUNT_CONFLICT');
    }
    throw error;
  }
}

async function updatePassword({ userId, expectedPasswordHash, passwordHash, currentSessionId }) {
  return db.withTransaction(async client => {
    const result = await client.query(
      `UPDATE users SET password_hash = $3, updated_at = NOW()
       WHERE id = $1 AND account_status = 'active' AND password_hash IS NOT DISTINCT FROM $2
       RETURNING id`,
      [userId, expectedPasswordHash, passwordHash]
    );
    if (!result.rowCount) return false;
    await client.query(
      `UPDATE user_sessions SET revoked_at = NOW()
       WHERE user_id = $1 AND session_id <> $2::uuid AND revoked_at IS NULL`,
      [userId, currentSessionId]
    );
    return true;
  });
}

async function getUserProfile(userId) {
  const result = await db.query(
    `SELECT u.*, p.profile_picture_url
     FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id
     WHERE u.id = $1 LIMIT 1`,
    [userId]
  );
  return mapUser(result.rows[0]);
}

async function updateUserProfile(userId, { name, age, mobile, profilePicture }) {
  if (!userId) throw appError('User ID is required.', 400, 'USER_ID_REQUIRED');
  const cleanName = String(name || '').trim();
  const parsedAge = age === '' || age === null || age === undefined ? null : Number(age);
  const normalizedMobile = normalizeMobile(mobile);
  if (cleanName.length < 2 || cleanName.length > 80) throw appError('Full name must be between 2 and 80 characters.', 400, 'INVALID_NAME');
  if (parsedAge !== null && (!Number.isInteger(parsedAge) || parsedAge < 1 || parsedAge > 120)) throw appError('Age must be a whole number between 1 and 120.', 400, 'INVALID_AGE');

  try {
    const updated = await db.withTransaction(async client => {
      const result = await client.query(
        `UPDATE users SET full_name = $2, age = $3, mobile_number = NULLIF($4, ''), updated_at = NOW()
         WHERE id = $1 AND account_status = 'active' RETURNING id`,
        [userId, cleanName, parsedAge, normalizedMobile]
      );
      if (!result.rowCount) return false;
      if (profilePicture !== undefined) {
        await client.query(
          `INSERT INTO user_profiles (user_id, profile_picture_url) VALUES ($1, $2)
           ON CONFLICT (user_id) DO UPDATE SET profile_picture_url = EXCLUDED.profile_picture_url, updated_at = NOW()`,
          [userId, profilePicture || null]
        );
      } else {
        await client.query('INSERT INTO user_profiles (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING', [userId]);
      }
      return true;
    });
    if (!updated) return null;
    return getUserProfile(userId);
  } catch (error) {
    if (error.code === '23505') throw appError('This mobile number is already associated with another account.', 409, 'MOBILE_ALREADY_IN_USE');
    throw error;
  }
}

module.exports = { findUserByMobile, findUserByEmail, findUserForPasswordAuth, findUserForPasswordAuthById, recordSuccessfulLogin, findUserById, createOrUpdateUser, createOrLinkGoogleUser, updatePassword, getUserProfile, updateUserProfile, normalizeMobile };
