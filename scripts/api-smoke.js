const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', 'server', '.env') });

const otpService = require('../server/services/otpService');
const baseUrl = process.env.BASE_URL || 'https://habit-tracker-4wo6.onrender.com';
const smokeOrigin = process.env.SMOKE_CORS_ORIGIN;

async function expectStatus(name, request, expectedStatus) {
  const response = await request;
  if (response.status !== expectedStatus) {
    throw new Error(`${name}: expected HTTP ${expectedStatus}, got ${response.status}`);
  }
  console.log(`PASS ${name} (HTTP ${response.status})`);
}

async function expectJsonStatus(name, request, expectedStatus, allowedOrigin) {
  const response = await request;
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error(`${name}: expected an application/json response`);
  }
  if (allowedOrigin && response.headers.get('access-control-allow-origin') !== allowedOrigin) {
    throw new Error(`${name}: expected Access-Control-Allow-Origin: ${allowedOrigin}`);
  }
  try {
    await response.json();
  } catch {
    throw new Error(`${name}: response body was not valid JSON`);
  }
  if (response.status !== expectedStatus) {
    throw new Error(`${name}: expected HTTP ${expectedStatus}, got ${response.status}`);
  }
  console.log(`PASS ${name} (HTTP ${response.status}, JSON)`);
}

async function run() {
  await expectJsonStatus('Health endpoint', fetch(`${baseUrl}/api/health`), 200);
  await expectStatus('Static frontend', fetch(`${baseUrl}/`), 200);
  const apiConfig = await fetch(`${baseUrl}/api-config.js`);
  const apiConfigSource = await apiConfig.text();
  if (!apiConfig.ok || !apiConfig.headers.get('content-type')?.includes('javascript') || !apiConfigSource.includes('window.HabitTrackerApi')) {
    throw new Error('Frontend API configuration must be served as JavaScript and define HabitTrackerApi.');
  }
  console.log('PASS Frontend API configuration is served as JavaScript');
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
  await expectJsonStatus('Unknown API route', fetch(`${baseUrl}/api/not-implemented`), 404);
  await expectJsonStatus('Unknown POST API route', fetch(`${baseUrl}/api/not-implemented`, { method: 'POST' }), 404);
  await expectJsonStatus('Auth-prefixed email OTP route', fetch(`${baseUrl}/api/auth/send-otp`, {
    method: 'POST', headers: { ...(smokeOrigin ? { Origin: smokeOrigin } : {}), 'Content-Type': 'application/json' }, body: JSON.stringify({ method: 'email', email: 'invalid' })
  }), 400, smokeOrigin);
  await expectJsonStatus('Email OTP alias route', fetch(`${baseUrl}/api/send-otp`, {
    method: 'POST', headers: { ...(smokeOrigin ? { Origin: smokeOrigin } : {}), 'Content-Type': 'application/json' }, body: JSON.stringify({ method: 'email', email: 'invalid' })
  }), 400, smokeOrigin);
  await expectJsonStatus('Auth-prefixed email resend route', fetch(`${baseUrl}/api/auth/resend-otp`, {
    method: 'POST', headers: { ...(smokeOrigin ? { Origin: smokeOrigin } : {}), 'Content-Type': 'application/json' }, body: JSON.stringify({ method: 'email', email: 'invalid' })
  }), 400, smokeOrigin);
  await expectJsonStatus('Email resend alias route', fetch(`${baseUrl}/api/resend-otp`, {
    method: 'POST', headers: { ...(smokeOrigin ? { Origin: smokeOrigin } : {}), 'Content-Type': 'application/json' }, body: JSON.stringify({ method: 'email', email: 'invalid' })
  }), 400, smokeOrigin);
  await expectJsonStatus('Auth-prefixed email verification route', fetch(`${baseUrl}/api/auth/verify-otp`, {
    method: 'POST', headers: { ...(smokeOrigin ? { Origin: smokeOrigin } : {}), 'Content-Type': 'application/json' }, body: JSON.stringify({ method: 'email', otp: '12345' })
  }), 400, smokeOrigin);
  await expectJsonStatus('Email verification alias route', fetch(`${baseUrl}/api/verify-otp`, {
    method: 'POST', headers: { ...(smokeOrigin ? { Origin: smokeOrigin } : {}), 'Content-Type': 'application/json' }, body: JSON.stringify({ method: 'email', otp: '12345' })
  }), 400, smokeOrigin);
  await expectJsonStatus('Malformed JSON request', fetch(`${baseUrl}/api/auth/send-otp`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{'
  }), 400);
  await expectJsonStatus('Habits require authentication', fetch(`${baseUrl}/api/habits`), 401);
  await expectJsonStatus('Owner analytics require authentication', fetch(`${baseUrl}/api/owner/stats`), 401);

  const userToken = otpService.generateSessionToken({ id: 'smoke-user', role: 'user', name: 'Smoke User' });
  await expectJsonStatus('User profile token', fetch(`${baseUrl}/api/me`, {
    headers: { Authorization: `Bearer ${userToken}` }
  }), 200);
  await expectJsonStatus('User token cannot read owner analytics', fetch(`${baseUrl}/api/owner/stats`, {
    headers: { Authorization: `Bearer ${userToken}` }
  }), 403);
  await expectJsonStatus('Untrusted CORS origin rejected', fetch(`${baseUrl}/api/health`, {
    headers: { Origin: 'https://notallowed.invalid' }
  }), 403);
  if (process.env.SMOKE_CORS_ORIGIN) {
    const response = await fetch(`${baseUrl}/api/health`, { headers: { Origin: process.env.SMOKE_CORS_ORIGIN } });
    if (response.headers.get('access-control-allow-origin') !== process.env.SMOKE_CORS_ORIGIN) {
      throw new Error('Configured frontend CORS origin was not returned by the API');
    }
    console.log('PASS Configured frontend CORS origin is allowed');

    const preflight = await fetch(`${baseUrl}/api/auth/send-otp`, {
      method: 'OPTIONS',
      headers: {
        Origin: process.env.SMOKE_CORS_ORIGIN,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type,authorization'
      }
    });
    const allowedHeaders = (preflight.headers.get('access-control-allow-headers') || '').toLowerCase();
    const allowedMethods = (preflight.headers.get('access-control-allow-methods') || '').toLowerCase();
    if (preflight.status !== 204
      || preflight.headers.get('access-control-allow-origin') !== process.env.SMOKE_CORS_ORIGIN
      || preflight.headers.get('access-control-allow-credentials') !== 'true'
      || !allowedMethods.split(/,\s*/).includes('post')
      || !allowedHeaders.split(/,\s*/).includes('content-type')
      || !allowedHeaders.split(/,\s*/).includes('authorization')) {
      throw new Error('OTP CORS preflight did not allow the frontend origin, POST method, and request headers.');
    }
    console.log('PASS OTP CORS preflight (POST, Content-Type, Authorization)');

  }
}

run().catch(error => {
  console.error(`FAIL ${error.message}`);
  process.exitCode = 1;
});
