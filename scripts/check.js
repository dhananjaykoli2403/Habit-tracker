const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const htmlPath = path.join(root, 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];

for (const [index, match] of scripts.entries()) {
  if (/\bsrc\s*=/.test(match[1])) continue;
  new vm.Script(match[2], { filename: `index.html inline script ${index + 1}` });
}

for (const file of [
  'server/server.js',
  'server/middleware/auth.js',
  'server/routes/auth.js',
  'server/routes/habits.js',
  'server/services/otpService.js',
  'server/services/userService.js'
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

for (const dependency of ['express', 'cors', 'dotenv', 'nodemailer']) {
  require.resolve(dependency, { paths: [root] });
}

console.log(`Project check passed: ${scripts.length} inline scripts, backend syntax, local assets, and runtime dependencies.`);
