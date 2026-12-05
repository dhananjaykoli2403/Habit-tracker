const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const frontendRoot = path.join(root, 'frontend');
const htmlPath = path.join(frontendRoot, 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
const envExample = require('dotenv').parse(fs.readFileSync(path.join(root, 'backend', '.env.example')));
const rootPackage = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const backendPackage = JSON.parse(fs.readFileSync(path.join(root, 'backend', 'package.json'), 'utf8'));
if (!Object.prototype.hasOwnProperty.call(envExample, 'DATABASE_URL')
  || !Object.prototype.hasOwnProperty.call(envExample, 'SESSION_SECRET')
  || envExample.GOOGLE_CLIENT_ID !== 'your_google_client_id'
  || envExample.NODE_ENV !== 'development'
  || envExample.DATABASE_URL
  || envExample.SESSION_SECRET) {
  throw new Error('backend/.env.example must define blank database/session credentials, the Google client ID placeholder, and NODE_ENV=development.');
}
if (rootPackage.scripts.start !== 'node backend/server.js' || rootPackage.scripts.dev !== 'node backend/server.js') {
  throw new Error('Run the unified Express application through the repository-root start/dev scripts.');
}
if (backendPackage.scripts && (backendPackage.scripts.start || backendPackage.scripts.dev)) {
  throw new Error('The backend workspace must not define duplicate server start/dev commands.');
}

const apiConfigScriptTag = '<script src="./api-config.js"></script>';
const apiConfigScriptPosition = html.indexOf(apiConfigScriptTag);
const firstApiUsePosition = html.indexOf('HabitTrackerApi.');
if (apiConfigScriptPosition < 0 || firstApiUsePosition < 0 || apiConfigScriptPosition > firstApiUsePosition) {
  throw new Error('api-config.js must be loaded before HabitTrackerApi is used.');
}
if (html.indexOf(apiConfigScriptTag, apiConfigScriptPosition + apiConfigScriptTag.length) >= 0) {
  throw new Error('index.html must load api-config.js only once.');
}

const apiConfigSource = fs.readFileSync(path.join(frontendRoot, 'api-config.js'), 'utf8');
const apiConfigScript = new vm.Script(apiConfigSource, { filename: 'api-config.js' });
function getFrontendApi({ hostname, protocol = 'http:', port = '', origin }) {
  const location = {
    hostname,
    protocol,
    port,
    origin: origin || `${protocol}//${hostname}${port ? `:${port}` : ''}`
  };
  const sandbox = { window: { location, fetch: () => Promise.resolve() } };
  apiConfigScript.runInNewContext(sandbox);
  return sandbox.window.HabitTrackerApi;
}

for (const hostname of ['localhost', '127.0.0.1']) {
  const api = getFrontendApi({ hostname, port: '3000' });
  if (api.baseUrl !== `http://${hostname}:3000` || api.url('/api/health') !== `http://${hostname}:3000/api/health`) {
    throw new Error(`Local API configuration is incorrect for ${hostname}:3000.`);
  }
}

for (const host of ['localhost', '127.0.0.1']) {
  try {
    getFrontendApi({ hostname: host, port: '5500' });
    throw new Error(`Local frontend served from ${host}:5500 should be rejected.`);
  } catch (error) {
    if (!error.message.includes('unified Express app at http://localhost:3000')) throw error;
  }
}

const renderOrigin = 'https://habit-tracker-4wo6.onrender.com';
const renderApi = getFrontendApi({
  hostname: 'habit-tracker-4wo6.onrender.com',
  protocol: 'https:',
  origin: renderOrigin
});
if (renderApi.baseUrl !== renderOrigin || renderApi.url('/api/health') !== `${renderOrigin}/api/health`) {
  throw new Error('Render-served frontend must call its same-origin API.');
}

const githubPagesApi = getFrontendApi({
  hostname: 'dhananjaykoli2403.github.io',
  protocol: 'https:',
  origin: 'https://dhananjaykoli2403.github.io'
});
if (githubPagesApi.baseUrl !== renderOrigin || githubPagesApi.url('/api/health') !== `${renderOrigin}/api/health`) {
  throw new Error('GitHub Pages must continue to use the deployed Render API.');
}

for (const [index, match] of scripts.entries()) {
  if (/\bsrc\s*=/.test(match[1])) continue;
  new vm.Script(match[2], { filename: `index.html inline script ${index + 1}` });
}

for (const file of [
  'backend/server.js',
  'backend/config/database.js',
  'backend/controllers/authController.js',
  'backend/controllers/userController.js',
  'backend/controllers/habitController.js',
  'backend/middleware/authMiddleware.js',
  'backend/middleware/errorHandler.js',
  'backend/middleware/rateLimit.js',
  'backend/routes/authRoutes.js',
  'backend/routes/userRoutes.js',
  'backend/routes/habitRoutes.js',
  'backend/services/emailService.js',
  'backend/services/googleAuthService.js',
  'backend/services/otpService.js',
  'backend/services/passwordService.js',
  'backend/services/userService.js',
  'backend/models/userModel.js',
  'backend/models/habitModel.js',
  'backend/models/authModel.js',
  'backend/utils/appError.js',
  'database/migrate.js',
  'scripts/check-google-auth.js',
  'database/check-connection.js',
  'database/import-json.js',
  'frontend/profile.js',
  'frontend/auth.js',
  'backend/package.json'
]) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  if (file.endsWith('.json')) JSON.parse(source);
  else new vm.Script(source, { filename: file });
}

for (const [, reference] of html.matchAll(/<(?:script|link)\b[^>]*(?:src|href)=["']([^"']+)["'][^>]*>/gi)) {
  if (/^(?:https?:|data:|#|\/\/)/i.test(reference)) continue;
  const localPath = path.resolve(frontendRoot, reference.split(/[?#]/)[0]);
  if (!localPath.startsWith(frontendRoot + path.sep) || !fs.existsSync(localPath)) {
    throw new Error(`Missing local frontend asset: ${reference}`);
  }
}

for (const dependency of ['express', 'cors', 'dotenv', 'nodemailer', 'pg', 'bcrypt', 'google-auth-library']) {
  require.resolve(dependency, { paths: [root] });
}

console.log(`Project check passed: ${scripts.length} inline scripts, backend syntax, local assets, and runtime dependencies.`);
