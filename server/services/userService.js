/**
 * ============================================================================
 * Habit Tracker - User & Isolated Habit Persistence Service
 *
 * Provides:
 * - Persistent User Account Management (create, retrieve, update)
 * - User Data Isolation (each user has their own separate habits)
 * - Platform Aggregate Analytics for Owner Dashboard
 * - Safe file-backed JSON storage in /server/data/
 * ============================================================================
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const dataDir = path.join(__dirname, '..', 'data');
const usersFilePath = path.join(dataDir, 'users.json');
const userHabitsFilePath = path.join(dataDir, 'user_habits.json');
const otpRecordsFilePath = path.join(dataDir, 'otp_records.json');

// Ensure data directory exists
function ensureDataDir() {
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  if (!fs.existsSync(usersFilePath)) {
    fs.writeFileSync(usersFilePath, JSON.stringify([], null, 2), 'utf8');
  }
  if (!fs.existsSync(userHabitsFilePath)) {
    fs.writeFileSync(userHabitsFilePath, JSON.stringify({}, null, 2), 'utf8');
  }
  if (!fs.existsSync(otpRecordsFilePath)) {
    fs.writeFileSync(otpRecordsFilePath, JSON.stringify({}, null, 2), 'utf8');
  }
}

// Safely read JSON file with concurrency fallback
function readJson(filePath, defaultValue) {
  ensureDataDir();
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    return raw ? JSON.parse(raw) : defaultValue;
  } catch (err) {
    console.error(`[UserService] Error reading ${filePath}:`, err.message);
    return defaultValue;
  }
}

// Safely write JSON file
function writeJson(filePath, data) {
  ensureDataDir();
  const tempPath = `${filePath}.tmp.${Date.now()}`;
  try {
    fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tempPath, filePath);
  } catch (err) {
    try { if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch {}
    console.error(`[UserService] Error writing ${filePath}:`, err.message);
    throw err;
  }
}

// Default habits template for new users
const DEFAULT_HABITS_TEMPLATE = [
  {
    id: 'h_read_1',
    name: 'Read 20 Pages',
    category: 'Learning',
    streak: 0,
    history: {},
    frequency: 'Daily',
    goal: 'Expand knowledge daily'
  },
  {
    id: 'h_meditate_2',
    name: 'Morning Meditation (10 min)',
    category: 'Mindfulness',
    streak: 0,
    history: {},
    frequency: 'Daily',
    goal: 'Calm and focused start'
  },
  {
    id: 'h_water_3',
    name: 'Drink 3L Water',
    category: 'Health',
    streak: 0,
    history: {},
    frequency: 'Daily',
    goal: 'Stay properly hydrated'
  },
  {
    id: 'h_workout_4',
    name: '30-Minute Workout',
    category: 'Health',
    streak: 0,
    history: {},
    frequency: 'Daily',
    goal: 'Daily physical strength'
  }
];

/**
 * Normalize mobile numbers (+91XXXXXXXXXX or 10 digits)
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
 * Find user by mobile number
 */
function findUserByMobile(mobile) {
  const norm = normalizeMobile(mobile);
  if (!norm) return null;
  const users = readJson(usersFilePath, []);
  return users.find(u => normalizeMobile(u.mobile) === norm) || null;
}

/**
 * Find user by email address
 */
function findUserByEmail(email) {
  if (!email) return null;
  const cleanEmail = String(email).trim().toLowerCase();
  const users = readJson(usersFilePath, []);
  return users.find(u => u.email && u.email.toLowerCase() === cleanEmail) || null;
}

/**
 * Find user by ID
 */
function findUserById(id) {
  if (!id) return null;
  const users = readJson(usersFilePath, []);
  return users.find(u => u.id === id) || null;
}

/**
 * Create or update user account after verification (prevents duplicate registrations)
 */
function createOrUpdateUser({ name, age, email, mobile }) {
  const normMobile = normalizeMobile(mobile);
  const cleanEmail = email ? String(email).trim().toLowerCase() : '';
  const users = readJson(usersFilePath, []);
  const now = new Date().toISOString();

  const emailIndex = cleanEmail
    ? users.findIndex(u => u.email && u.email.toLowerCase() === cleanEmail)
    : -1;
  const mobileIndex = normMobile
    ? users.findIndex(u => normalizeMobile(u.mobile) === normMobile)
    : -1;

  if (emailIndex >= 0 && mobileIndex >= 0 && emailIndex !== mobileIndex) {
    const err = new Error('Email or mobile number is already registered to another account.');
    err.status = 409;
    err.code = 'DUPLICATE_USER_CONFLICT';
    throw err;
  }

  const existingIndex = emailIndex >= 0 ? emailIndex : mobileIndex;

  let user = null;
  if (existingIndex >= 0) {
    // Update existing user profile
    user = users[existingIndex];
    if (name) user.name = String(name).trim();
    if (age !== undefined && age !== null && age !== '' && Number.isFinite(Number(age))) {
      user.age = parseInt(age, 10);
    }
    if (cleanEmail) user.email = cleanEmail;
    if (normMobile) user.mobile = normMobile;
    user.updatedAt = now;
    users[existingIndex] = user;
  } else {
    // Create new user account
    const userId = 'usr_' + Date.now().toString(36) + '_' + crypto.randomBytes(4).toString('hex');
    user = {
      id: userId,
      name: name ? String(name).trim() : 'Habit Tracker Member',
      age: age ? parseInt(age, 10) : null,
      email: cleanEmail,
      mobile: normMobile,
      profilePicture: null,
      role: 'user',
      createdAt: now,
      updatedAt: now
    };
    users.push(user);

    // Initialize habits template for new user
    const habitsStore = readJson(userHabitsFilePath, {});
    habitsStore[userId] = DEFAULT_HABITS_TEMPLATE.map(h => ({
      ...h,
      id: `h_${userId}_${Math.random().toString(36).slice(2, 8)}`
    }));
    writeJson(userHabitsFilePath, habitsStore);
  }

  writeJson(usersFilePath, users);
  return user;
}

/** Return the public profile fields for one persisted user. */
function getUserProfile(userId) {
  const user = findUserById(userId);
  if (!user) return null;
  return {
    id: user.id,
    name: user.name || 'Habit Tracker Member',
    age: user.age ?? null,
    email: user.email || '',
    mobile: user.mobile || '',
    profilePicture: user.profilePicture || null,
    createdAt: user.createdAt || null,
    role: user.role || 'user'
  };
}

/** Update profile fields for the identified account without changing its identity. */
function updateUserProfile(userId, { name, age, mobile, profilePicture }) {
  if (!userId) throw new Error('User ID is required');
  const users = readJson(usersFilePath, []);
  const userIndex = users.findIndex(user => user.id === userId);
  if (userIndex < 0) return null;

  const user = users[userIndex];
  const normalizedMobile = mobile ? normalizeMobile(mobile) : '';
  if (normalizedMobile) {
    const duplicate = users.find(candidate => candidate.id !== userId
      && normalizeMobile(candidate.mobile) === normalizedMobile);
    if (duplicate) {
      const error = new Error('This mobile number is already associated with another account.');
      error.status = 409;
      error.code = 'MOBILE_ALREADY_IN_USE';
      throw error;
    }
  }

  user.name = String(name).trim();
  user.age = age === '' || age === null ? null : Number(age);
  user.mobile = normalizedMobile;
  if (profilePicture !== undefined) user.profilePicture = profilePicture || null;
  user.updatedAt = new Date().toISOString();
  users[userIndex] = user;
  writeJson(usersFilePath, users);
  return getUserProfile(userId);
}

/**
 * Persistent OTP record store helpers (server/data/otp_records.json)
 */
function getOtpRecord(target) {
  if (!target) return null;
  const records = readJson(otpRecordsFilePath, {});
  return records[target] || null;
}

function saveOtpRecord(target, record) {
  if (!target) return;
  const records = readJson(otpRecordsFilePath, {});
  records[target] = record;
  writeJson(otpRecordsFilePath, records);
}

function deleteOtpRecord(target) {
  if (!target) return;
  const records = readJson(otpRecordsFilePath, {});
  if (records[target]) {
    delete records[target];
    writeJson(otpRecordsFilePath, records);
  }
}

function cleanupExpiredOtps(retentionMs = 24 * 60 * 60 * 1000) {
  const records = readJson(otpRecordsFilePath, {});
  const now = Date.now();
  let changed = false;
  for (const [target, record] of Object.entries(records)) {
    // Keep recently expired/verified records briefly for status/cooldown, purge older ones
    if (record && record.expiresAt && (now - record.expiresAt > retentionMs)) {
      delete records[target];
      changed = true;
    }
  }
  if (changed) {
    writeJson(otpRecordsFilePath, records);
  }
}

/**
 * Get isolated habit records for a specific user
 */
function getUserHabits(userId) {
  if (!userId) return [];
  const habitsStore = readJson(userHabitsFilePath, {});
  if (!habitsStore[userId]) {
    // Create default list for this user
    habitsStore[userId] = DEFAULT_HABITS_TEMPLATE.map(h => ({
      ...h,
      id: `h_${userId}_${Math.random().toString(36).slice(2, 8)}`
    }));
    writeJson(userHabitsFilePath, habitsStore);
  }
  return habitsStore[userId];
}

/**
 * Save isolated habit records for a specific user
 */
function saveUserHabits(userId, habits) {
  if (!userId) throw new Error('User ID is required');
  if (!Array.isArray(habits)) throw new Error('Habits must be an array');

  const habitsStore = readJson(userHabitsFilePath, {});
  habitsStore[userId] = habits;
  writeJson(userHabitsFilePath, habitsStore);
  return habitsStore[userId];
}

/**
 * Compute aggregate statistics for the Owner Dashboard
 */
function getOwnerStats() {
  const users = readJson(usersFilePath, []);
  const habitsStore = readJson(userHabitsFilePath, {});

  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const weekAgo = new Date(now.getTime() - (7 * 24 * 60 * 60 * 1000));
  const monthAgo = new Date(now.getTime() - (30 * 24 * 60 * 60 * 1000));

  let totalUsers = users.length;
  let activeTodayCount = 0;
  let totalHabitsCount = 0;
  let weeklyCompletions = 0;
  let monthlyCompletions = 0;
  let totalCompletions = 0;
  let totalConsistencySum = 0;
  let usersWithHabitsCount = 0;

  const usersList = users.map(user => {
    const userHabits = habitsStore[user.id] || [];
    const habitCount = userHabits.length;
    totalHabitsCount += habitCount;

    let userCompletions = 0;
    let userDoneToday = 0;

    userHabits.forEach(h => {
      if (h.history && h.history[todayStr] === 'Completed') {
        userDoneToday++;
      }
      Object.entries(h.history || {}).forEach(([dateStr, status]) => {
        if (status === 'Completed') {
          userCompletions++;
          totalCompletions++;
          const d = new Date(dateStr);
          if (d >= weekAgo) weeklyCompletions++;
          if (d >= monthAgo) monthlyCompletions++;
        }
      });
    });

    if (userDoneToday > 0) {
      activeTodayCount++;
    }

    const pct = habitCount > 0 ? Math.round((userDoneToday / habitCount) * 100) : 0;
    if (habitCount > 0) {
      totalConsistencySum += pct;
      usersWithHabitsCount++;
    }

    return {
      id: user.id,
      name: user.name || 'Member',
      email: user.email || '',
      mobile: user.mobile ? ('******' + user.mobile.slice(-4)) : '',
      habitsCount: habitCount,
      doneToday: userDoneToday,
      percentToday: pct,
      totalCheckins: userCompletions,
      isActive: userDoneToday > 0,
      createdAt: user.createdAt
    };
  });

  const avgConsistency = usersWithHabitsCount > 0
    ? Math.round(totalConsistencySum / usersWithHabitsCount)
    : 0;

  return {
    totalUsers,
    activeToday: activeTodayCount,
    totalHabits: totalHabitsCount,
    avgConsistency: `${avgConsistency}%`,
    weeklyCompletions,
    monthlyCompletions,
    yearlyCompletions: totalCompletions,
    usersList
  };
}

module.exports = {
  findUserByMobile,
  findUserByEmail,
  findUserById,
  createOrUpdateUser,
  getUserProfile,
  updateUserProfile,
  getUserHabits,
  saveUserHabits,
  getOwnerStats,
  normalizeMobile,
  getOtpRecord,
  saveOtpRecord,
  deleteOtpRecord,
  cleanupExpiredOtps
};
