const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const frontendRoot = path.join(root, 'frontend');
const htmlPath = path.join(frontendRoot, 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
const envExample = require('dotenv').parse(fs.readFileSync(path.join(root, 'backend', '.env.example')));
if (!Object.prototype.hasOwnProperty.call(envExample, 'DATABASE_URL')
  || !Object.prototype.hasOwnProperty.call(envExample, 'SESSION_SECRET')
  || envExample.NODE_ENV !== 'development'
  || envExample.DATABASE_URL
  || envExample.SESSION_SECRET) {
  throw new Error('backend/.env.example must define blank DATABASE_URL and SESSION_SECRET values and NODE_ENV=development.');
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
function getFrontendApi(hostname) {
  const sandbox = { window: { location: { hostname }, fetch: () => Promise.resolve() } };
  apiConfigScript.runInNewContext(sandbox);
  return sandbox.window.HabitTrackerApi;
}

for (const hostname of ['localhost', '127.0.0.1']) {
  const api = getFrontendApi(hostname);
  if (api.url('/api/health') !== `http://${hostname}:3000/api/health`) {
    throw new Error(`Local API configuration is incorrect for ${hostname}.`);
  }
}

const productionApi = getFrontendApi('habit-tracker.github.io');
if (productionApi.baseUrl) {
  if (productionApi.url('/api/health') !== `${productionApi.baseUrl}/api/health`) {
    throw new Error('Production API configuration does not preserve the API route.');
  }
} else {
  try {
    productionApi.url('/api/health');
    throw new Error('Unconfigured production API should be rejected.');
  } catch (error) {
    if (!error.message.includes('production API is not configured')) throw error;
  }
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
  'backend/services/otpService.js',
  'backend/services/passwordService.js',
  'backend/services/userService.js',
  'backend/models/userModel.js',
  'backend/models/habitModel.js',
  'backend/models/authModel.js',
  'backend/utils/appError.js',
  'database/migrate.js',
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

for (const dependency of ['express', 'cors', 'dotenv', 'nodemailer', 'pg', 'bcrypt']) {
  require.resolve(dependency, { paths: [root] });
}

console.log(`Project check passed: ${scripts.length} inline scripts, backend syntax, local assets, and runtime dependencies.`);
