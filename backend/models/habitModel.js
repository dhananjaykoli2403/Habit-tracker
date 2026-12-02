const crypto = require('crypto');
const db = require('../config/database');
const appError = require('../utils/appError');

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

module.exports = { getUserHabits, saveUserHabits, createHabit, updateHabit, deleteHabit, completeHabit, getHabitLogs, getProgress, getOwnerStats };
