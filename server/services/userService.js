/** PostgreSQL persistence for users, profiles, OTPs, sessions, habits and analytics. */

const crypto = require('crypto');
const db = require('../../database/connection');

function appError(message, status, code) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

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

async function createOrUpdateUser({ name, age, email, mobile, emailVerified = false, verifiedMethod, verifiedTarget }) {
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
             account_status = 'active',
             last_login = NOW(),
             updated_at = NOW()
           WHERE id = $1 RETURNING *`,
          [existing.id, cleanName, parsedAge, normalizedMobile, Boolean(emailVerified)]
        );
        row = result.rows[0];
      } else {
        const id = `usr_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}`;
        const result = await client.query(
          `INSERT INTO users (id, full_name, email, email_verified, mobile_number, age, last_login)
           VALUES ($1, $2, NULLIF($3, ''), $4, NULLIF($5, ''), $6, NOW()) RETURNING *`,
          [id, cleanName, cleanEmail, Boolean(emailVerified), normalizedMobile, parsedAge]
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

function mapHabit(row) {
  const extras = row.extra_data && typeof row.extra_data === 'object' ? row.extra_data : {};
  return {
    ...extras,
    id: row.id,
    name: row.habit_name,
    description: row.description || '',
    category: row.category,
    streak: Number(row.streak || 0),
    history: row.history || {},
    frequency: row.frequency,
    goal: row.goal || '',
    startDate: row.start_date,
    createdAt: row.created_at
  };
}

async function getUserHabits(userId, client = db) {
  if (!userId) return [];
  const result = await client.query(
    `SELECT h.id, h.habit_name, h.description, h.category, h.frequency, h.goal,
            h.start_date, h.streak, h.extra_data, h.created_at,
            COALESCE(jsonb_object_agg(to_char(l.completion_date, 'YYYY-MM-DD'), l.completion_status)
              FILTER (WHERE l.completion_date IS NOT NULL), '{}'::jsonb) AS history
     FROM habits h LEFT JOIN habit_logs l ON l.habit_id = h.id AND l.user_id = h.user_id
     WHERE h.user_id = $1 AND h.status = 'active'
     GROUP BY h.id ORDER BY h.created_at, h.id`,
    [userId]
  );
  return result.rows.map(mapHabit);
}

function normalizeHistory(history) {
  if (history === undefined || history === null) return [];
  if (typeof history !== 'object' || Array.isArray(history)) throw appError('Habit history must be an object keyed by date.', 400, 'INVALID_HABIT_HISTORY');
  return Object.entries(history).map(([date, status]) => {
    const parsedDate = new Date(`${date}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
      throw appError('Habit history contains an invalid date.', 400, 'INVALID_HABIT_DATE');
    }
    if (typeof status !== 'string' || !status.trim() || status.length > 40) {
      throw appError('Habit history contains an invalid completion status.', 400, 'INVALID_HABIT_STATUS');
    }
    return [date, status.trim()];
  });
}

function habitExtraData(habit) {
  const extra = { ...habit };
  for (const key of ['id', 'name', 'description', 'category', 'frequency', 'goal', 'streak', 'history', 'startDate', 'createdAt']) delete extra[key];
  return extra;
}

async function saveHabitRows(client, userId, habits, archiveMissing = true) {
  const ids = [];
  for (const habit of habits) {
    if (!habit || typeof habit !== 'object' || Array.isArray(habit)) throw appError('Each habit must be an object.', 400, 'INVALID_HABIT');
    const id = habit.id ? String(habit.id) : `h_${crypto.randomUUID()}`;
    const name = String(habit.name || '').trim();
    if (id.length > 140 || name.length < 1 || name.length > 120) throw appError('Habit names must be between 1 and 120 characters.', 400, 'INVALID_HABIT_NAME');
    const category = String(habit.category || 'Custom').trim().slice(0, 40) || 'Custom';
    const frequency = String(habit.frequency || 'Daily').trim().slice(0, 40) || 'Daily';
    const description = String(habit.description || '').slice(0, 4000);
    const goal = String(habit.goal || '').slice(0, 1000);
    const streak = Number.isInteger(Number(habit.streak)) && Number(habit.streak) >= 0 ? Number(habit.streak) : 0;
    const extra = habitExtraData(habit);
    const inserted = await client.query(
      `INSERT INTO habits (id, user_id, habit_name, description, category, frequency, goal, streak, extra_data)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
       ON CONFLICT (id) DO UPDATE SET
         habit_name = EXCLUDED.habit_name, description = EXCLUDED.description,
         category = EXCLUDED.category, frequency = EXCLUDED.frequency, goal = EXCLUDED.goal,
         streak = EXCLUDED.streak, extra_data = EXCLUDED.extra_data,
         status = 'active', updated_at = NOW()
       WHERE habits.user_id = EXCLUDED.user_id
       RETURNING id`,
      [id, userId, name, description, category, frequency, goal, streak, JSON.stringify(extra)]
    );
    if (!inserted.rowCount) throw appError('A habit could not be saved for this account.', 403, 'HABIT_OWNERSHIP_ERROR');
    ids.push(id);

    const entries = normalizeHistory(habit.history);
    for (const [date, status] of entries) {
      await client.query(
        `INSERT INTO habit_logs (user_id, habit_id, completion_date, completion_status)
         VALUES ($1, $2, $3::date, $4)
         ON CONFLICT (habit_id, completion_date) DO UPDATE
           SET completion_status = EXCLUDED.completion_status, updated_at = NOW()
         WHERE habit_logs.user_id = EXCLUDED.user_id`,
        [userId, id, date, status]
      );
    }
    await client.query(
      'DELETE FROM habit_logs WHERE user_id = $1 AND habit_id = $2 AND NOT (completion_date = ANY($3::date[]))',
      [userId, id, entries.map(entry => entry[0])]
    );
  }

  if (archiveMissing) {
    await client.query(
      `UPDATE habits SET status = 'archived', updated_at = NOW()
       WHERE user_id = $1 AND status = 'active' AND NOT (id = ANY($2::text[]))`,
      [userId, ids]
    );
  }
  return ids;
}

async function saveUserHabits(userId, habits) {
  if (!userId) throw appError('User ID is required.', 400, 'USER_ID_REQUIRED');
  if (!Array.isArray(habits) || habits.length > 500) throw appError('Habits must be an array with no more than 500 items.', 400, 'INVALID_HABITS');
  await db.withTransaction(async client => {
    const user = await client.query('SELECT id FROM users WHERE id = $1 AND account_status = $2 FOR UPDATE', [userId, 'active']);
    if (!user.rowCount) throw appError('User account was not found.', 404, 'USER_NOT_FOUND');
    await saveHabitRows(client, userId, habits);
  });
  return getUserHabits(userId);
}

async function createHabit(userId, input) {
  const habit = { ...input, id: `h_${crypto.randomUUID()}`, history: {} };
  await db.withTransaction(async client => {
    const user = await client.query('SELECT id FROM users WHERE id = $1 AND account_status = $2 FOR UPDATE', [userId, 'active']);
    if (!user.rowCount) throw appError('User account was not found.', 404, 'USER_NOT_FOUND');
    await saveHabitRows(client, userId, [habit], false);
  });
  const result = await db.query('SELECT id, habit_name, description, category, frequency, goal, start_date, streak, extra_data, created_at,\'{}\'::jsonb AS history FROM habits WHERE id = $1 AND user_id = $2', [habit.id, userId]);
  return result.rows[0] ? mapHabit(result.rows[0]) : null;
}

async function updateHabit(userId, habitId, updates) {
  const name = updates.name === undefined ? null : String(updates.name).trim();
  if (name !== null && (name.length < 1 || name.length > 120)) throw appError('Habit names must be between 1 and 120 characters.', 400, 'INVALID_HABIT_NAME');
  const result = await db.query(
    `UPDATE habits SET habit_name = COALESCE($3, habit_name), description = COALESCE($4, description),
       category = COALESCE($5, category), frequency = COALESCE($6, frequency), goal = COALESCE($7, goal), updated_at = NOW()
     WHERE id = $1 AND user_id = $2 AND status = 'active' RETURNING id`,
    [habitId, userId, name, updates.description ?? null, updates.category ?? null, updates.frequency ?? null, updates.goal ?? null]
  );
  if (!result.rowCount) return null;
  const habits = await getUserHabits(userId);
  return habits.find(habit => habit.id === habitId) || null;
}

async function deleteHabit(userId, habitId) {
  const result = await db.query(
    `UPDATE habits SET status = 'archived', updated_at = NOW()
     WHERE id = $1 AND user_id = $2 AND status = 'active' RETURNING id`,
    [habitId, userId]
  );
  return result.rowCount > 0;
}

async function completeHabit(userId, habitId, date, status = 'Completed') {
  const result = await db.query(
    `INSERT INTO habit_logs (user_id, habit_id, completion_date, completion_status)
     SELECT $1, h.id, $3::date, $4 FROM habits h
     WHERE h.id = $2 AND h.user_id = $1 AND h.status = 'active'
     ON CONFLICT (habit_id, completion_date) DO UPDATE
       SET completion_status = EXCLUDED.completion_status, updated_at = NOW()
     WHERE habit_logs.user_id = EXCLUDED.user_id
     RETURNING id, user_id, habit_id, to_char(completion_date, 'YYYY-MM-DD') AS completion_date, completion_status, created_at`,
    [userId, habitId, date, status]
  );
  return result.rows[0] || null;
}

async function getHabitLogs(userId, habitId, { from, to } = {}) {
  const habit = await db.query('SELECT id FROM habits WHERE id = $1 AND user_id = $2', [habitId, userId]);
  if (!habit.rowCount) return null;
  const result = await db.query(
    `SELECT to_char(completion_date, 'YYYY-MM-DD') AS completion_date, completion_status, created_at
     FROM habit_logs WHERE user_id = $1 AND habit_id = $2
       AND ($3::date IS NULL OR completion_date >= $3::date)
       AND ($4::date IS NULL OR completion_date <= $4::date)
     ORDER BY completion_date DESC`,
    [userId, habitId, from || null, to || null]
  );
  return result.rows;
}

async function getProgress(userId) {
  const todayResult = await db.query(
    `SELECT COUNT(*) FILTER (WHERE status = 'active')::int AS total_habits,
            COUNT(*) FILTER (WHERE status = 'active' AND EXISTS (
              SELECT 1 FROM habit_logs l WHERE l.habit_id = habits.id AND l.user_id = habits.user_id
                AND l.completion_date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date AND l.completion_status = 'Completed'
            ))::int AS completed_today
     FROM habits WHERE user_id = $1`,
    [userId]
  );
  const weekly = await db.query(
    `SELECT to_char(completion_date, 'YYYY-MM-DD') AS date,
            COUNT(*) FILTER (WHERE completion_status = 'Completed')::int AS completed
     FROM habit_logs WHERE user_id = $1 AND completion_date >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date - INTERVAL '6 days'
       AND completion_date <= (NOW() AT TIME ZONE 'Asia/Kolkata')::date
     GROUP BY completion_date ORDER BY completion_date`,
    [userId]
  );
  const totals = await db.query(
    `SELECT COUNT(*) FILTER (WHERE completion_status = 'Completed' AND completion_date >= date_trunc('month', NOW() AT TIME ZONE 'Asia/Kolkata')::date)::int AS monthly_completions,
            COUNT(*) FILTER (WHERE completion_status = 'Completed' AND completion_date >= date_trunc('year', NOW() AT TIME ZONE 'Asia/Kolkata')::date)::int AS yearly_completions,
            COUNT(*) FILTER (WHERE completion_status = 'Completed')::int AS all_time_completions
     FROM habit_logs WHERE user_id = $1`,
    [userId]
  );
  const row = todayResult.rows[0] || { total_habits: 0, completed_today: 0 };
  return {
    today: {
      totalHabits: row.total_habits,
      completed: row.completed_today,
      percent: row.total_habits ? Math.round((row.completed_today / row.total_habits) * 100) : 0
    },
    weekly: weekly.rows,
    monthlyCompletions: totals.rows[0].monthly_completions,
    yearlyCompletions: totals.rows[0].yearly_completions,
    allTimeCompletions: totals.rows[0].all_time_completions
  };
}

async function getOwnerStats() {
  const [totals, users] = await Promise.all([
    db.query(
      `SELECT COUNT(DISTINCT u.id)::int AS total_users,
              COUNT(DISTINCT l.user_id) FILTER (WHERE l.completion_date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date AND l.completion_status = 'Completed')::int AS active_today,
              (SELECT COUNT(*)::int FROM habits WHERE status = 'active') AS total_habits,
              COUNT(*) FILTER (WHERE l.completion_status = 'Completed' AND l.completion_date >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date - INTERVAL '6 days')::int AS weekly_completions,
              COUNT(*) FILTER (WHERE l.completion_status = 'Completed' AND l.completion_date >= date_trunc('month', NOW() AT TIME ZONE 'Asia/Kolkata')::date)::int AS monthly_completions,
              COUNT(*) FILTER (WHERE l.completion_status = 'Completed' AND l.completion_date >= date_trunc('year', NOW() AT TIME ZONE 'Asia/Kolkata')::date)::int AS yearly_completions
       FROM users u LEFT JOIN habit_logs l ON l.user_id = u.id WHERE u.role = 'user'`
    ),
    db.query(
      `WITH habit_counts AS (
         SELECT user_id, COUNT(*)::int AS count FROM habits WHERE status = 'active' GROUP BY user_id
       ), daily AS (
         SELECT user_id, COUNT(*)::int AS completed FROM habit_logs
         WHERE completion_date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date AND completion_status = 'Completed' GROUP BY user_id
       ), checkins AS (
         SELECT user_id, COUNT(*)::int AS count FROM habit_logs WHERE completion_status = 'Completed' GROUP BY user_id
       )
       SELECT u.id, u.full_name AS name, COALESCE(u.email, '') AS email,
              CASE WHEN COALESCE(u.mobile_number, '') = '' THEN '' ELSE '******' || RIGHT(u.mobile_number, 4) END AS mobile,
              COALESCE(h.count, 0)::int AS habits_count, COALESCE(d.completed, 0)::int AS done_today,
              CASE WHEN COALESCE(h.count, 0) = 0 THEN 0 ELSE ROUND(COALESCE(d.completed, 0) * 100.0 / h.count)::int END AS percent_today,
              COALESCE(c.count, 0)::int AS total_checkins, COALESCE(d.completed, 0) > 0 AS is_active,
              u.created_at AS created_at
       FROM users u LEFT JOIN habit_counts h ON h.user_id = u.id
         LEFT JOIN daily d ON d.user_id = u.id LEFT JOIN checkins c ON c.user_id = u.id
       WHERE u.role = 'user' ORDER BY u.created_at DESC`
    )
  ]);
  const stat = totals.rows[0] || {};
  const usersList = users.rows.map(row => ({
    id: row.id, name: row.name, email: row.email, mobile: row.mobile,
    habitsCount: row.habits_count, doneToday: row.done_today,
    percentToday: row.percent_today, totalCheckins: row.total_checkins,
    isActive: row.is_active, createdAt: row.created_at
  }));
  const usersWithHabits = usersList.filter(user => user.habitsCount > 0);
  const avg = usersWithHabits.length
    ? Math.round(usersWithHabits.reduce((sum, user) => sum + user.percentToday, 0) / usersWithHabits.length)
    : 0;
  return {
    totalUsers: stat.total_users || 0,
    activeToday: stat.active_today || 0,
    totalHabits: stat.total_habits || 0,
    avgConsistency: `${avg}%`,
    weeklyCompletions: stat.weekly_completions || 0,
    monthlyCompletions: stat.monthly_completions || 0,
    yearlyCompletions: stat.yearly_completions || 0,
    usersList
  };
}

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
    userId: context.userId || null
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
    mobile: record.mobile || '', userId: record.userId || null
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
    await client.query('UPDATE otp_challenges SET verified_at = NOW() WHERE target = $1', [target]);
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

async function markOtpVerified(target, maxAttempts = 3) {
  const result = await db.query(
    `UPDATE otp_challenges SET verified_at = NOW()
     WHERE target = $1 AND verified_at IS NULL AND expires_at > NOW() AND attempts < $2
     RETURNING *`,
    [target, maxAttempts]
  );
  if (!result.rowCount) return null;
  return mapOtp(result.rows[0]);
}

async function recordFailedOtpAttempt(target, maxAttempts = 3) {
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

module.exports = {
  findUserByMobile, findUserByEmail, findUserById, createOrUpdateUser,
  getUserProfile, updateUserProfile, getUserHabits, saveUserHabits,
  createHabit, updateHabit, deleteHabit, completeHabit, getHabitLogs, getProgress,
  getOwnerStats, normalizeMobile, getOtpRecord, saveOtpRecord, verifyAndConsumeOtp,
  markOtpVerified, recordFailedOtpAttempt, deleteOtpRecord, cleanupExpiredOtps, claimOtpCooldown,
  releaseOtpCooldown, createSession, isSessionActive, revokeSession, consumeRateLimit
};
