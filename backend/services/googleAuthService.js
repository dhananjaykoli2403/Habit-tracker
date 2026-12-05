const { OAuth2Client } = require('google-auth-library');
const appError = require('../utils/appError');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const GOOGLE_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);

function getGoogleClientId() {
  return (process.env.GOOGLE_CLIENT_ID || '').trim();
}

function isGoogleConfigured() {
  return Boolean(getGoogleClientId());
}

function validateGooglePayload(payload, clientId) {
  if (!payload || typeof payload !== 'object') {
    throw appError('Google did not return a valid identity.', 401, 'INVALID_GOOGLE_CREDENTIAL');
  }
  if (!GOOGLE_ISSUERS.has(payload.iss)) {
    throw appError('Google identity token issuer is invalid.', 401, 'INVALID_GOOGLE_CREDENTIAL');
  }
  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!audiences.includes(clientId) || (payload.azp && payload.azp !== clientId)) {
    throw appError('Google identity token was issued for a different application.', 401, 'INVALID_GOOGLE_AUDIENCE');
  }
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(Number(payload.exp)) || Number(payload.exp) <= now) {
    throw appError('Google identity token has expired.', 401, 'GOOGLE_TOKEN_EXPIRED');
  }
  if (typeof payload.sub !== 'string' || !payload.sub.trim() || payload.sub.length > 255) {
    throw appError('Google identity token is missing a valid user ID.', 401, 'INVALID_GOOGLE_SUBJECT');
  }
  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  if (!email || email.length > 254 || !EMAIL_REGEX.test(email)) {
    throw appError('Google did not return a valid email address.', 401, 'INVALID_GOOGLE_EMAIL');
  }
  if (payload.email_verified !== true) {
    throw appError('Google must verify your email address before you can sign in.', 401, 'GOOGLE_EMAIL_NOT_VERIFIED');
  }

  const name = typeof payload.name === 'string' ? payload.name.trim().slice(0, 80) : '';
  let picture = null;
  if (typeof payload.picture === 'string' && payload.picture.length <= 2048) {
    try {
      const parsedPicture = new URL(payload.picture);
      if (parsedPicture.protocol === 'https:') picture = parsedPicture.toString();
    } catch {}
  }

  return { googleSub: payload.sub, email, name, picture };
}

async function verifyGoogleIdToken(idToken, options = {}) {
  const clientId = (options.clientId || getGoogleClientId()).trim();
  if (!clientId) {
    throw appError('Google Sign-In is not configured. Set GOOGLE_CLIENT_ID on the backend.', 503, 'GOOGLE_AUTH_NOT_CONFIGURED');
  }
  if (typeof idToken !== 'string' || idToken.length < 20 || idToken.length > 16384) {
    throw appError('Google sign-in credential is invalid. Please try again.', 401, 'INVALID_GOOGLE_CREDENTIAL');
  }

  const client = options.oauthClient || new OAuth2Client(clientId);
  let payload;
  try {
    const ticket = await client.verifyIdToken({ idToken, audience: clientId });
    payload = ticket.getPayload();
  } catch {
    throw appError('Google could not verify this sign-in. Please choose your account and try again.', 401, 'INVALID_GOOGLE_CREDENTIAL');
  }
  return validateGooglePayload(payload, clientId);
}

module.exports = { getGoogleClientId, isGoogleConfigured, validateGooglePayload, verifyGoogleIdToken };
