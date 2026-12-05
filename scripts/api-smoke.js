const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', 'backend', '.env') });

const baseUrl = process.env.BASE_URL || 'http://127.0.0.1:3000';
const smokeOrigin = process.env.SMOKE_CORS_ORIGIN;

async function expectStatus(name, request, expectedStatus) {
  const response = await request;
  const expectedStatuses = Array.isArray(expectedStatus) ? expectedStatus : [expectedStatus];
  if (!expectedStatuses.includes(response.status)) {
    throw new Error(`${name}: expected HTTP ${expectedStatuses.join(' or ')}, got ${response.status}`);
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
  const expectedStatuses = Array.isArray(expectedStatus) ? expectedStatus : [expectedStatus];
  if (!expectedStatuses.includes(response.status)) {
    throw new Error(`${name}: expected HTTP ${expectedStatuses.join(' or ')}, got ${response.status}`);
  }
  console.log(`PASS ${name} (HTTP ${response.status}, JSON)`);
}

async function run() {
  await expectJsonStatus('Health endpoint', fetch(`${baseUrl}/api/health`), 200);
  const googleConfig = await fetch(`${baseUrl}/api/auth/google/config`);
  const googleConfigBody = await googleConfig.json();
  if (googleConfig.status !== 200 || typeof googleConfigBody.enabled !== 'boolean') {
    throw new Error('Google Sign-In configuration endpoint must return its enabled state.');
  }
  console.log('PASS Google Sign-In configuration endpoint');
  await expectJsonStatus('Google auth rejects a missing credential', fetch(`${baseUrl}/api/auth/google`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({})
  }), [401, 429, 503]);
  await expectStatus('Static frontend', fetch(`${baseUrl}/`), 200);
  const apiConfig = await fetch(`${baseUrl}/api-config.js`);
  const apiConfigSource = await apiConfig.text();
  if (!apiConfig.ok || !apiConfig.headers.get('content-type')?.includes('javascript') || !apiConfigSource.includes('window.HabitTrackerApi')) {
    throw new Error('Frontend API configuration must be served as JavaScript and define HabitTrackerApi.');
  }
  console.log('PASS Frontend API configuration is served as JavaScript');
  const profileScript = await fetch(`${baseUrl}/profile.js`);
  const profileSource = await profileScript.text();
  if (!profileScript.ok || !profileScript.headers.get('content-type')?.includes('javascript') || !profileSource.includes('HabitTrackerProfile')) {
    throw new Error('Profile client script must be served as JavaScript.');
  }
  console.log('PASS Profile client script is served as JavaScript');
  const authScript = await fetch(`${baseUrl}/auth.js`);
  const authSource = await authScript.text();
  if (!authScript.ok || !authScript.headers.get('content-type')?.includes('javascript') || !authSource.includes('HabitTrackerAuth')) {
    throw new Error('Password authentication client script must be served as JavaScript.');
  }
  console.log('PASS Password authentication client script is served as JavaScript');
  const backendSource = await fetch(`${baseUrl}/backend/services/otpService.js`);
  if (!backendSource.headers.get('content-type')?.includes('text/html')) {
    throw new Error('Backend source path must not expose source files.');
  }
  console.log('PASS Backend source is not served publicly');
  const privateData = await fetch(`${baseUrl}/backend/data/users.json`);
  if (!privateData.headers.get('content-type')?.includes('text/html')) {
    throw new Error('Backend data path must not expose private records.');
  }
  console.log('PASS Backend data is not served publicly');
  await expectJsonStatus('Unknown API route', fetch(`${baseUrl}/api/not-implemented`), 404);
  await expectJsonStatus('Unknown POST API route', fetch(`${baseUrl}/api/not-implemented`, { method: 'POST' }), 404);
  await expectJsonStatus('Auth-prefixed email OTP route', fetch(`${baseUrl}/api/auth/send-otp`, {
    method: 'POST', headers: { ...(smokeOrigin ? { Origin: smokeOrigin } : {}), 'Content-Type': 'application/json' }, body: JSON.stringify({ method: 'email', email: 'invalid' })
  }), [400, 429], smokeOrigin);
  await expectJsonStatus('Password registration input validation', fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'invalid' })
  }), 400);
  await expectJsonStatus('Password login input validation', fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'invalid' })
  }), 400);
  await expectJsonStatus('Password recovery input validation', fetch(`${baseUrl}/api/auth/forgot-password`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'invalid' })
  }), 400);
  await expectJsonStatus('Password reset input validation', fetch(`${baseUrl}/api/auth/reset-password`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'short' })
  }), 400);
  await expectJsonStatus('Email OTP alias route', fetch(`${baseUrl}/api/send-otp`, {
    method: 'POST', headers: { ...(smokeOrigin ? { Origin: smokeOrigin } : {}), 'Content-Type': 'application/json' }, body: JSON.stringify({ method: 'email', email: 'invalid' })
  }), [400, 429], smokeOrigin);
  await expectJsonStatus('Auth-prefixed email resend route', fetch(`${baseUrl}/api/auth/resend-otp`, {
    method: 'POST', headers: { ...(smokeOrigin ? { Origin: smokeOrigin } : {}), 'Content-Type': 'application/json' }, body: JSON.stringify({ method: 'email', email: 'invalid' })
  }), [400, 429], smokeOrigin);
  await expectJsonStatus('Email resend alias route', fetch(`${baseUrl}/api/resend-otp`, {
    method: 'POST', headers: { ...(smokeOrigin ? { Origin: smokeOrigin } : {}), 'Content-Type': 'application/json' }, body: JSON.stringify({ method: 'email', email: 'invalid' })
  }), [400, 429], smokeOrigin);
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
  await expectJsonStatus('Profile requires authentication', fetch(`${baseUrl}/api/profile`), 401);
  await expectJsonStatus('Password change requires authentication', fetch(`${baseUrl}/api/auth/change-password`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ newPassword: 'not-used' })
  }), 401);
  await expectJsonStatus('Authentication session requires authentication', fetch(`${baseUrl}/api/auth/me`), 401);
  await expectJsonStatus('Current user requires authentication', fetch(`${baseUrl}/api/me`), 401);
  await expectJsonStatus('Profile edits require authentication', fetch(`${baseUrl}/api/profile`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Smoke Test', age: 30 })
  }), 401);
  await expectJsonStatus('Email change requests require authentication', fetch(`${baseUrl}/api/profile/change-email`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'smoke@example.invalid' })
  }), 401);
  await expectJsonStatus('Email change verification requires authentication', fetch(`${baseUrl}/api/profile/change-email/verify`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'smoke@example.invalid', otp: '123456' })
  }), 401);
  await expectJsonStatus('Habit creation requires authentication', fetch(`${baseUrl}/api/habits`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Smoke Test' })
  }), 401);
  await expectJsonStatus('Habit edits require authentication', fetch(`${baseUrl}/api/habits/smoke-id`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Smoke Test' })
  }), 401);
  await expectJsonStatus('Habit archives require authentication', fetch(`${baseUrl}/api/habits/smoke-id`, { method: 'DELETE' }), 401);
  await expectJsonStatus('Habit completion requires authentication', fetch(`${baseUrl}/api/habits/smoke-id/complete`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date: '2026-12-02' })
  }), 401);
  await expectJsonStatus('Progress requires authentication', fetch(`${baseUrl}/api/progress`), 401);
  await expectJsonStatus('Owner analytics require authentication', fetch(`${baseUrl}/api/owner/stats`), 401);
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
