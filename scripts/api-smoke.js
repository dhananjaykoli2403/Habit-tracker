const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', 'server', '.env') });

const otpService = require('../server/services/otpService');
const baseUrl = process.env.BASE_URL || 'http://localhost:3000';

async function expectStatus(name, request, expectedStatus) {
  const response = await request;
  if (response.status !== expectedStatus) {
    throw new Error(`${name}: expected HTTP ${expectedStatus}, got ${response.status}`);
  }
  console.log(`PASS ${name} (HTTP ${response.status})`);
}

async function run() {
  await expectStatus('Health endpoint', fetch(`${baseUrl}/api/health`), 200);
  await expectStatus('Static frontend', fetch(`${baseUrl}/`), 200);
  const backendSource = await fetch(`${baseUrl}/server/services/otpService.js`);
  if (!backendSource.headers.get('content-type')?.includes('text/html')) {
    throw new Error('Backend source path must not expose source files.');
  }
  console.log('PASS Backend source is not served publicly');
  const privateData = await fetch(`${baseUrl}/server/data/users.json`);
  if (!privateData.headers.get('content-type')?.includes('text/html')) {
    throw new Error('Backend data path must not expose private records.');
  }
  console.log('PASS Backend data is not served publicly');
  await expectStatus('Unknown API route', fetch(`${baseUrl}/api/not-implemented`), 404);
  await expectStatus('Habits require authentication', fetch(`${baseUrl}/api/habits`), 401);
  await expectStatus('Owner analytics require authentication', fetch(`${baseUrl}/api/owner/stats`), 401);

  const userToken = otpService.generateSessionToken({ id: 'smoke-user', role: 'user', name: 'Smoke User' });
  await expectStatus('User profile token', fetch(`${baseUrl}/api/me`, {
    headers: { Authorization: `Bearer ${userToken}` }
  }), 200);
  await expectStatus('User token cannot read owner analytics', fetch(`${baseUrl}/api/owner/stats`, {
    headers: { Authorization: `Bearer ${userToken}` }
  }), 403);
  await expectStatus('Untrusted CORS origin rejected', fetch(`${baseUrl}/api/health`, {
    headers: { Origin: 'https://notallowed.invalid' }
  }), 403);
}

run().catch(error => {
  console.error(`FAIL ${error.message}`);
  process.exitCode = 1;
});
