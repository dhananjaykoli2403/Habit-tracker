const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const dotenv = require('dotenv');
const db = require('./connection');

dotenv.config({ path: path.join(__dirname, '..', 'server', '.env') });

const dataDir = path.join(__dirname, '..', 'server', 'data');
const dryRun = process.argv.includes('--dry-run');

function readJson(name, fallback) {
  const file = path.join(dataDir, name);
  if (!fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function normalizeMobile(value) {
  if (!value) return null;
  const clean = String(value).replace(/[^\d+]/g, '');
  if (!clean) return null;
  if (clean.startsWith('+')) return clean;
  if (clean.startsWith('91') && clean.length === 12) return `+${clean}`;
  if (clean.length === 10) return `+91${clean}`;
  return `+${clean}`;
}

function isoDate(value, fallback) {
  const candidate = value ? String(value).slice(0, 10) : '';
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(candidate) ? new Date(`${candidate}T00:00:00Z`) : null;
  return parsed && !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === candidate ? candidate : fallback;
}

function validProfilePicture(value) {
  if (typeof value !== 'string' || value.length > 720000) return null;
  const match = value.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!match) return null;
  const bytes = Buffer.from(match[2], 'base64');
  return bytes.length > 0 && bytes.length <= 512 * 1024 ? value : null;
}

function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function extraData(habit) {
  const extra = { ...habit };
  for (const key of ['id', 'name', 'description', 'category', 'frequency', 'goal', 'streak', 'history', 'startDate', 'createdAt']) delete extra[key];
  return extra;
}

async function importLegacyData() {
  const users = readJson('users.json', []);
  const habitsByUser = readJson('user_habits.json', {});
  const otpRecords = readJson('otp_records.json', {});
  if (!Array.isArray(users) || !habitsByUser || typeof habitsByUser !== 'object' || Array.isArray(habitsByUser)) {
    throw new Error('Legacy users or habits JSON has an unexpected shape.');
  }
  const habitsCount = Object.values(habitsByUser).reduce((count, habits) => count + (Array.isArray(habits) ? habits.length : 0), 0);
  const otpCount = Object.values(otpRecords || {}).filter(record => record && Number(record.expiresAt) > Date.now()).length;
  if (dryRun) {
    console.log(`Dry run only: ${users.length} user records, ${habitsCount} habits, and ${otpCount} unexpired OTP challenges found. No database or source JSON changes were made.`);
    return;
  }

  const stats = { usersImported: 0, usersAlreadyPresent: 0, userConflicts: 0, invalidProfilePictures: 0, habitsImported: 0, habitIdConflicts: 0, logsImported: 0, otpChallengesImported: 0 };
  await db.withTransaction(async client => {
    const importedUserIds = new Set();
    for (const user of users) {
      if (!user || !user.id || !user.name || String(user.name).trim().length < 2) continue;
      const email = user.email ? String(user.email).trim().toLowerCase() : null;
      const mobile = normalizeMobile(user.mobile);
      const sameId = await client.query('SELECT id FROM users WHERE id = $1', [String(user.id)]);
      if (sameId.rowCount) {
        const profilePicture = await client.query('SELECT 1 FROM user_profiles WHERE user_id = $1', [String(user.id)]);
        if (!profilePicture.rowCount) {
          const picture = validProfilePicture(user.profilePicture);
          if (user.profilePicture && !picture) stats.invalidProfilePictures++;
          await client.query('INSERT INTO user_profiles (user_id, profile_picture_url) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING', [String(user.id), picture]);
        }
        importedUserIds.add(String(user.id));
        stats.usersAlreadyPresent++;
        continue;
      }
      const conflict = await client.query(
        `SELECT id FROM users WHERE ($1::text IS NOT NULL AND lower(email) = $1)
           OR ($2::text IS NOT NULL AND mobile_number = $2) LIMIT 1`,
        [email, mobile]
      );
      if (conflict.rowCount) {
        stats.userConflicts++;
        continue;
      }
      const createdAt = user.createdAt && !Number.isNaN(new Date(user.createdAt).getTime()) ? new Date(user.createdAt) : new Date();
      const updatedAt = user.updatedAt && !Number.isNaN(new Date(user.updatedAt).getTime()) ? new Date(user.updatedAt) : createdAt;
      await client.query(
        `INSERT INTO users (id, full_name, email, email_verified, mobile_number, age, account_status, role, created_at, updated_at, last_login)
         VALUES ($1, $2, $3, FALSE, $4, $5, 'active', 'user', $6, $7, NULL)`,
        [String(user.id), String(user.name).trim().slice(0, 80), email, mobile,
          Number.isInteger(Number(user.age)) && Number(user.age) >= 1 && Number(user.age) <= 120 ? Number(user.age) : null,
          createdAt, updatedAt]
      );
      const picture = validProfilePicture(user.profilePicture);
      if (user.profilePicture && !picture) stats.invalidProfilePictures++;
      await client.query(
        'INSERT INTO user_profiles (user_id, profile_picture_url, created_at, updated_at) VALUES ($1, $2, $3, $4) ON CONFLICT (user_id) DO NOTHING',
        [String(user.id), picture, createdAt, updatedAt]
      );
      importedUserIds.add(String(user.id));
      stats.usersImported++;
    }

    const templates = await client.query('SELECT template_key, habit_name, category, frequency, goal FROM habit_templates WHERE enabled = TRUE ORDER BY position, template_key');
    for (const user of users) {
      const userId = user && user.id ? String(user.id) : '';
      if (!userId || !importedUserIds.has(userId)) continue;
      const legacyHabits = Array.isArray(habitsByUser[userId]) ? habitsByUser[userId] : [];
      if (!legacyHabits.length) {
        for (const template of templates.rows) {
          const id = `h_${userId}_${template.template_key}`;
          const inserted = await client.query(
            'INSERT INTO habits (id, user_id, habit_name, category, frequency, goal) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING RETURNING id',
            [id, userId, template.habit_name, template.category, template.frequency, template.goal]
          );
          stats.habitsImported += inserted.rowCount;
        }
        continue;
      }
      for (const habit of legacyHabits) {
        if (!habit || !habit.id || !habit.name) continue;
        const createdAt = habit.createdAt && !Number.isNaN(new Date(habit.createdAt).getTime()) ? new Date(habit.createdAt) : new Date();
        const inserted = await client.query(
          `INSERT INTO habits (id, user_id, habit_name, description, category, frequency, goal, start_date, streak, extra_data, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$11)
           ON CONFLICT (id) DO NOTHING RETURNING id`,
          [String(habit.id), userId, String(habit.name).trim().slice(0, 120), String(habit.description || '').slice(0, 4000),
            String(habit.category || 'Custom').slice(0, 40), String(habit.frequency || 'Daily').slice(0, 40),
            String(habit.goal || '').slice(0, 1000), isoDate(habit.startDate || createdAt, new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())),
            Number.isInteger(Number(habit.streak)) && Number(habit.streak) >= 0 ? Number(habit.streak) : 0,
            JSON.stringify(extraData(habit)), createdAt]
        );
        if (inserted.rowCount) stats.habitsImported++;
        const ownedHabit = await client.query('SELECT 1 FROM habits WHERE id = $1 AND user_id = $2', [String(habit.id), userId]);
        if (!ownedHabit.rowCount) {
          stats.habitIdConflicts++;
          continue;
        }
        const history = habit.history && typeof habit.history === 'object' && !Array.isArray(habit.history) ? Object.entries(habit.history) : [];
        for (const [date, status] of history) {
          if (!isIsoDate(date) || typeof status !== 'string' || !status.trim()) continue;
          const log = await client.query(
            `INSERT INTO habit_logs (user_id, habit_id, completion_date, completion_status, created_at)
             VALUES ($1,$2,$3::date,$4,$5) ON CONFLICT (habit_id,completion_date) DO NOTHING RETURNING id`,
            [userId, String(habit.id), date, status.trim().slice(0, 40), createdAt]
          );
          stats.logsImported += log.rowCount;
        }
      }
    }

    for (const [target, record] of Object.entries(otpRecords || {})) {
      if (!record || !record.hashedOtp || !record.salt || !record.expiresAt || Number(record.expiresAt) <= Date.now()) continue;
      const context = { name: record.name || '', age: record.age ?? null, email: record.email || '', mobile: record.mobile || '', userId: record.userId || null };
      const inserted = await client.query(
        `INSERT INTO otp_challenges (id,target,method,otp_hash,salt,expires_at,attempts,last_sent_at,verified_at,challenge_type,context,provider)
         VALUES ($1::uuid,$2,$3,$4,$5,to_timestamp($6::double precision/1000.0),$7,to_timestamp($8::double precision/1000.0),$9,$10,$11::jsonb,$12)
         ON CONFLICT (target) DO NOTHING RETURNING id`,
        [crypto.randomUUID(), target, record.method === 'mobile' ? 'mobile' : 'email', record.hashedOtp, record.salt, Number(record.expiresAt),
          Number(record.attempts || 0), Number(record.lastSentAt || Date.now()), record.verifiedAt || null,
          record.type || 'signup', JSON.stringify(context), record.verifyService ? 'twilio_verify' : 'custom']
      );
      stats.otpChallengesImported += inserted.rowCount;
    }
  });

  console.log('Legacy JSON import complete. Existing PostgreSQL records and all source JSON files were preserved.');
  for (const [key, value] of Object.entries(stats)) console.log(`${key}: ${value}`);
  if (stats.userConflicts) console.log('Some source accounts matched a different existing database ID; review those records before retrying those users.');
  if (stats.invalidProfilePictures) console.log('Some legacy profile pictures were skipped because they were not supported images within the size limit.');
  if (stats.habitIdConflicts) console.log('Some source habit IDs already belong to a different user; their logs were skipped for manual review.');
}

importLegacyData()
  .catch(error => {
    console.error(`Legacy import failed: ${error.code || error.name}. Run migrations first and verify the source JSON files and DATABASE_URL.`);
    process.exitCode = 1;
  })
  .finally(() => db.closePool().catch(() => {}));
