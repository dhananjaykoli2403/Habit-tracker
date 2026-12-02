const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const htmlPath = path.join(root, 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];

const apiConfigScriptTag = '<script src="./api-config.js"></script>';
const apiConfigScriptPosition = html.indexOf(apiConfigScriptTag);
const firstApiUsePosition = html.indexOf('HabitTrackerApi.');
if (apiConfigScriptPosition < 0 || firstApiUsePosition < 0 || apiConfigScriptPosition > firstApiUsePosition) {
  throw new Error('api-config.js must be loaded before HabitTrackerApi is used.');
}
if (html.indexOf(apiConfigScriptTag, apiConfigScriptPosition + apiConfigScriptTag.length) >= 0) {
  throw new Error('index.html must load api-config.js only once.');
}

const apiConfigSource = fs.readFileSync(path.join(root, 'api-config.js'), 'utf8');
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
  'server/server.js',
  'server/middleware/auth.js',
  'server/routes/auth.js',
  'server/routes/habits.js',
  'server/routes/progress.js',
  'server/services/otpService.js',
  'server/services/userService.js',
  'server/middleware/errorHandler.js',
  'database/connection.js',
  'database/migrate.js',
  'database/import-json.js',
  'profile.js'
]) {
  new vm.Script(fs.readFileSync(path.join(root, file), 'utf8'), { filename: file });
}

for (const [, reference] of html.matchAll(/<(?:script|link)\b[^>]*(?:src|href)=["']([^"']+)["'][^>]*>/gi)) {
  if (/^(?:https?:|data:|#|\/\/)/i.test(reference)) continue;
  const localPath = path.resolve(root, reference.split(/[?#]/)[0]);
  if (!localPath.startsWith(root + path.sep) || !fs.existsSync(localPath)) {
    throw new Error(`Missing local frontend asset: ${reference}`);
  }
}

for (const dependency of ['express', 'cors', 'dotenv', 'nodemailer', 'pg']) {
  require.resolve(dependency, { paths: [root] });
}

console.log(`Project check passed: ${scripts.length} inline scripts, backend syntax, local assets, and runtime dependencies.`);
