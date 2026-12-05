const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

process.env.SESSION_SECRET = 'google-auth-check-session-secret-32-bytes-minimum';
const database = require('../backend/config/database');
const userService = require('../backend/services/userService');
const googleAuthService = require('../backend/services/googleAuthService');
const otpService = require('../backend/services/otpService');
const authController = require('../backend/controllers/authController');

const state = { users: [], profiles: new Map(), habits: [], sessions: [] };
const templates = [{ template_key: 'morning', habit_name: 'Morning Walk', category: 'Health', frequency: 'Daily', goal: '10 minutes' }];

function result(rows = []) {
  return { rows, rowCount: rows.length };
}

const fakeClient = {
  async query(sql, params = []) {
    const statement = sql.replace(/\s+/g, ' ').trim().toLowerCase();
    if (statement.includes('pg_advisory_xact_lock')) return result();
    if (statement.startsWith('select * from users where google_sub =')) {
      return result(state.users.filter(user => user.google_sub === params[0]));
    }
    if (statement.startsWith('select * from users where lower(email) =')) {
      return result(state.users.filter(user => user.email && user.email.toLowerCase() === params[0]));
    }
    if (statement.startsWith('insert into users (id, full_name, email, email_verified, google_sub, last_login)')) {
      const [id, fullName, email, googleSub] = params;
      if (state.users.some(user => user.email && user.email.toLowerCase() === email.toLowerCase() || user.google_sub === googleSub)) {
        const error = new Error('unique constraint');
        error.code = '23505';
        throw error;
      }
      const user = {
        id, full_name: fullName, email, email_verified: true, google_sub: googleSub,
        mobile_number: null, age: null, password_hash: null, role: 'user', account_status: 'active'
      };
      state.users.push(user);
      return result([user]);
    }
    if (statement.startsWith('update users set email = $2, email_verified = true, google_sub = $3')) {
      const [id, email, googleSub] = params;
      const user = state.users.find(entry => entry.id === id);
      if (!user) return result();
      if (state.users.some(entry => entry.id !== id && (entry.email && entry.email.toLowerCase() === email.toLowerCase() || entry.google_sub === googleSub))) {
        const error = new Error('unique constraint');
        error.code = '23505';
        throw error;
      }
      user.email = email;
      user.email_verified = true;
      user.google_sub = googleSub;
      return result([user]);
    }
    if (statement.startsWith('insert into user_profiles (user_id) values')) {
      if (!state.profiles.has(params[0])) state.profiles.set(params[0], null);
      return result();
    }
    if (statement.startsWith('select template_key, habit_name, category, frequency, goal from habit_templates')) {
      return result(templates);
    }
    if (statement.startsWith('insert into habits')) {
      if (!state.habits.some(habit => habit.id === params[0])) {
        state.habits.push({ id: params[0], user_id: params[1], habit_name: params[2], category: params[3], frequency: params[4], goal: params[5] });
      }
      return result();
    }
    if (statement.startsWith('insert into user_profiles (user_id, profile_picture_url)')) {
      const [userId, picture] = params;
      if (!state.profiles.has(userId)) state.profiles.set(userId, picture);
      else if (!state.profiles.get(userId) && picture) state.profiles.set(userId, picture);
      return result();
    }
    if (statement.startsWith('select u.*, p.profile_picture_url from users u')) {
      const user = state.users.find(entry => entry.id === params[0]);
      return result(user ? [{ ...user, profile_picture_url: state.profiles.get(user.id) || null }] : []);
    }
    throw new Error(`Unexpected fake database query: ${statement}`);
  }
};

const originalWithTransaction = database.withTransaction;
const originalQuery = database.query;
database.withTransaction = callback => callback(fakeClient);
database.query = async (sql, params = []) => {
  const statement = sql.replace(/\s+/g, ' ').trim().toLowerCase();
  if (statement.startsWith('insert into user_sessions')) {
    state.sessions.push({ session_id: params[0], user_id: params[1], role: params[2], expires_at: params[3] });
    return result();
  }
  throw new Error(`Unexpected fake database query: ${statement}`);
};

function googlePayload(overrides = {}) {
  return {
    iss: 'https://accounts.google.com',
    aud: 'habit-tracker-test-client',
    sub: 'google-user-001',
    email: 'new.user@example.com',
    email_verified: true,
    name: 'New Google User',
    picture: 'https://lh3.googleusercontent.com/avatar.png',
    exp: Math.floor(Date.now() / 1000) + 600,
    ...overrides
  };
}

function clientReturning(payload) {
  return { verifyIdToken: async ({ idToken, audience }) => {
    assert.equal(idToken, 'test-google-token-value');
    assert.equal(audience, 'habit-tracker-test-client');
    return { getPayload: () => payload };
  } };
}

function seedUser({ id, email, googleSub = null, name = 'Existing User', verified = false, age = 32, mobile = '+919876543210', passwordHash = 'preserve-password-hash', role = 'user' }) {
  state.users.push({
    id, email, google_sub: googleSub, full_name: name, email_verified: verified,
    age, mobile_number: mobile, password_hash: passwordHash, role, account_status: 'active'
  });
}

async function checkGoogleDashboardRedirect() {
  const nodes = new Map();
  const makeNode = () => {
    const classes = new Set();
    return {
      classList: {
        add: (...names) => names.forEach(name => classes.add(name)),
        remove: (...names) => names.forEach(name => classes.delete(name)),
        contains: name => classes.has(name),
        toggle(name, force) {
          if (force === undefined ? !classes.has(name) : force) classes.add(name);
          else classes.delete(name);
          return classes.has(name);
        }
      },
      style: {}, attributes: {}, value: '', checked: false, disabled: false,
      addEventListener() {}, setAttribute(name, value) { this.attributes[name] = value; },
      removeAttribute(name) { delete this.attributes[name]; }, replaceChildren() {},
      getBoundingClientRect() { return { width: 360 }; }, textContent: '',
      focus() {}, reset() {}, appendChild() {}
    };
  };
  const getNode = id => {
    if (!nodes.has(id)) nodes.set(id, makeNode());
    return nodes.get(id);
  };
  const storage = () => {
    const data = new Map();
    return {
      getItem: key => data.get(key) || null,
      setItem: (key, value) => data.set(key, String(value)),
      removeItem: key => data.delete(key),
      _data: data
    };
  };
  const fakeWindow = {};
  const googleClient = {
    initialize(options) { this.options = options; },
    renderButton() {}
  };
  const success = { success: true, token: 'habit-session-token', user: { id: 'dashboard-google-user', name: 'Google User', role: 'user' } };
  const frontendSandbox = {
    console, Promise, TextEncoder, setTimeout, clearTimeout,
    sessionStorage: storage(), localStorage: storage(),
    document: {
      getElementById: getNode,
      createElement: () => makeNode(),
      head: { appendChild(script) {
        fakeWindow.google = { accounts: { id: googleClient } };
        queueMicrotask(() => script.onload());
      } },
      documentElement: getNode('documentElement'),
      body: getNode('body'),
      addEventListener() {}
    },
    HabitTrackerApi: {
      async fetch(requestPath) {
        const body = requestPath === '/api/auth/google/config'
          ? { success: true, enabled: true, clientId: 'habit-tracker-test-client' }
          : success;
        return { ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => JSON.stringify(body) };
      }
    },
    parseApiResponse: async response => JSON.parse(await response.text()),
    startScreen: getNode('startScreen'), accessScreen: getNode('accessScreen'),
    ownerLockScreen: getNode('ownerLockScreen'), ownerDashboardContainer: getNode('ownerDashboardContainer'),
    dashboardContainer: getNode('dashboardContainer'),
    syncAuthenticatedHabits: async () => {}, loadHabits() {}, renderApp() {}, updateUserGreeting() {}, showToast() {}
  };
  Object.assign(fakeWindow, frontendSandbox);
  fakeWindow.HabitTrackerProfile = { refresh: async () => {} };
  frontendSandbox.window = fakeWindow;
  frontendSandbox.globalThis = fakeWindow;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'frontend', 'auth.js'), 'utf8'), frontendSandbox, { filename: 'frontend/auth.js' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(typeof googleClient.options.callback, 'function', 'GIS should receive the credential callback.');
  await googleClient.options.callback({ credential: 'test-gis-credential' });
  assert.equal(frontendSandbox.sessionStorage.getItem('habit_tracker_session'), success.token);
  assert.equal(getNode('dashboardContainer').classList.contains('flex'), true, 'Successful Google login should open the dashboard.');
  assert.equal(getNode('dashboardContainer').classList.contains('hidden'), false);
  assert.equal(getNode('reg-modal').classList.contains('pointer-events-none'), true, 'Successful Google login should close the registration modal.');
}

async function main() {
  let verified = await googleAuthService.verifyGoogleIdToken('test-google-token-value', {
    clientId: 'habit-tracker-test-client', oauthClient: clientReturning(googlePayload())
  });
  assert.equal(verified.googleSub, 'google-user-001');
  assert.equal(verified.email, 'new.user@example.com');
  assert.equal(verified.picture, 'https://lh3.googleusercontent.com/avatar.png');

  for (const invalid of [
    { ...googlePayload(), aud: 'other-client' },
    { ...googlePayload(), exp: Math.floor(Date.now() / 1000) - 1 },
    { ...googlePayload(), email_verified: false },
    { ...googlePayload(), sub: '' },
    { ...googlePayload(), email: 'not-an-email' }
  ]) {
    await assert.rejects(
      googleAuthService.verifyGoogleIdToken('test-google-token-value', {
        clientId: 'habit-tracker-test-client', oauthClient: clientReturning(invalid)
      }),
      error => error.status === 401
    );
  }

  await assert.rejects(
    googleAuthService.verifyGoogleIdToken('not.a.valid.google.id.token', { clientId: 'habit-tracker-test-client' }),
    error => error.code === 'INVALID_GOOGLE_CREDENTIAL' && error.status === 401
  );

  const created = await userService.createOrLinkGoogleUser(verified);
  assert.equal(state.users.length, 1, 'Google registration should create one user.');
  assert.equal(created.emailVerified, true);
  assert.equal(created.profilePicture, verified.picture);
  assert.equal(state.habits.filter(habit => habit.user_id === created.id).length, 1, 'New Google users should receive default habits.');

  const sessionToken = await otpService.generateSessionToken(created);
  const sessionClaims = JSON.parse(Buffer.from(sessionToken.split('.')[1], 'base64url').toString('utf8'));
  assert.equal(state.sessions.length, 1, 'Google login should persist a session.');
  assert.equal(state.sessions[0].user_id, created.id);
  assert.equal(sessionClaims.id, created.id);

  const originalVerifier = googleAuthService.verifyGoogleIdToken;
  googleAuthService.verifyGoogleIdToken = async idToken => {
    assert.equal(idToken, 'controller-google-token');
    return verified;
  };
  const controllerResponse = {
    statusCode: 0,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
  try {
    await authController.googleLogin({ body: { idToken: 'controller-google-token' } }, controllerResponse);
  } finally {
    googleAuthService.verifyGoogleIdToken = originalVerifier;
  }
  assert.equal(controllerResponse.statusCode, 200);
  assert.equal(controllerResponse.body.success, true);
  assert.equal(controllerResponse.body.user.id, created.id);
  assert.equal(state.sessions.length, 2, 'The Google auth endpoint should create a persisted session.');

  const returning = await userService.createOrLinkGoogleUser(verified);
  assert.equal(returning.id, created.id, 'Existing Google login should resolve to the original account.');
  assert.equal(state.users.length, 1, 'Existing Google login must not duplicate the account.');

  seedUser({ id: 'otp-existing-user', email: 'linked.user@example.com', name: 'User Edited Name', verified: false });
  const prior = state.users.find(user => user.id === 'otp-existing-user');
  state.profiles.set(prior.id, 'data:image/png;base64,existing-profile');
  state.habits.push({ id: 'existing-habit-1', user_id: prior.id, progress: { completed: 17 } });
  const linked = await userService.createOrLinkGoogleUser({
    googleSub: 'google-linked-user', email: 'linked.user@example.com', name: 'Google Profile Name', picture: 'https://lh3.googleusercontent.com/new.png'
  });
  assert.equal(linked.id, prior.id, 'A matching verified email should link to the existing account.');
  assert.equal(linked.name, 'User Edited Name', 'Account linking should preserve the existing profile name.');
  assert.equal(linked.profilePicture, 'data:image/png;base64,existing-profile', 'Account linking should preserve an existing profile picture.');
  assert.equal(prior.password_hash, 'preserve-password-hash', 'Account linking should preserve existing credentials.');
  assert.equal(prior.age, 32);
  assert.equal(prior.mobile_number, '+919876543210');
  assert.deepEqual(state.habits.find(habit => habit.id === 'existing-habit-1').progress, { completed: 17 });
  assert.equal(state.users.length, 2, 'Linking should not create a duplicate account.');

  seedUser({ id: 'another-google-user', email: 'claimed@example.com', googleSub: 'google-owner-sub' });
  await assert.rejects(
    userService.createOrLinkGoogleUser({ googleSub: 'different-sub', email: 'claimed@example.com', name: 'Duplicate' }),
    error => error.code === 'GOOGLE_ACCOUNT_CONFLICT' && error.status === 409
  );
  assert.equal(state.users.length, 3, 'A conflicting verified email must not create an account.');

  seedUser({ id: 'owner-user', email: 'owner@example.com', role: 'owner' });
  await assert.rejects(
    userService.createOrLinkGoogleUser({ googleSub: 'owner-sub', email: 'owner@example.com', name: 'Owner' }),
    error => error.code === 'OWNER_LOGIN_REQUIRED' && error.status === 403
  );
  await checkGoogleDashboardRedirect();

  console.log('Google auth checks passed: official verifier rejects a malformed token; claim validation, registration, existing login, safe email linking, duplicate rejection, profile preservation, session creation, and dashboard activation work.');
}

main().finally(() => {
  database.withTransaction = originalWithTransaction;
  database.query = originalQuery;
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
