/** Email OTP delivery through SMTP or Resend. */
const path = require('path');

require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
let smtpTransporter;

function readEnv(name) {
  return String(process.env[name] || '').trim();
}

function emailError(code, message) {
  const error = new Error(message);
  error.status = 503;
  error.code = code;
  error.expose = true;
  error.isEmailProviderError = true;
  return error;
}

function normalizeEmailError(error, provider = 'SMTP') {
  if (error && error.isEmailProviderError) return error;

  const code = String(error && error.code || '').toUpperCase();
  const responseCode = Number(error && error.responseCode || 0);
  const safeErrorText = String(error && error.message || '');
  if (code === 'EAUTH' || responseCode === 535 || /535[-\s].*(?:username|password|authentication)|invalid login/i.test(safeErrorText)) {
    return emailError(
      'EMAIL_SMTP_AUTH_FAILED',
      'Gmail rejected SMTP authentication. Check that SMTP_USER is the Gmail account that created the Google App Password, then replace SMTP_PASS with that App Password.'
    );
  }
  if (['ECONNECTION', 'ESOCKET', 'EDNS', 'ESERVFAIL', 'EREFUSED', 'ETIMEDOUT', 'ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', 'ENOTFOUND', 'EAI_AGAIN', 'EAI_FAIL', 'EAI_NONAME', 'EAI_NODATA', 'ERR_TLS_CERT_ALTNAME_INVALID', 'CERT_HAS_EXPIRED'].includes(code)) {
    return emailError(
      'EMAIL_SMTP_CONNECTION_FAILED',
      'The email server could not be reached. Check the SMTP host, port, and network connection, then try again.'
    );
  }
  if (responseCode >= 500 || code === 'EENVELOPE' || code === 'EMESSAGE') {
    return emailError(
      'EMAIL_DELIVERY_FAILED',
      'The email provider rejected delivery. Check the recipient address and the sender address configured for this provider.'
    );
  }
  return emailError(
    'EMAIL_DELIVERY_FAILED',
    `${provider} could not send the verification email. Check the email provider configuration and try again.`
  );
}

function senderAddress(value) {
  const text = String(value || '').trim();
  const match = text.match(/<([^<>]+)>/);
  return (match ? match[1] : text).trim().toLowerCase();
}

function getSmtpConfig() {
  const host = readEnv('SMTP_HOST').toLowerCase();
  const user = readEnv('SMTP_USER');
  // Google App Passwords are often copied with visual spaces between groups.
  const pass = readEnv('SMTP_PASS').replace(/\s+/g, '');
  const portValue = readEnv('SMTP_PORT');
  const port = portValue ? Number.parseInt(portValue, 10) : (host === 'smtp.gmail.com' ? 465 : 587);
  const secureValue = readEnv('SMTP_SECURE').toLowerCase();
  const secure = secureValue ? secureValue === 'true' : port === 465;
  const from = readEnv('SMTP_FROM') || (user ? `Habit Tracker <${user}>` : '');

  if (!host || !user || !pass) {
    throw emailError(
      'EMAIL_SMTP_CONFIG_INCOMPLETE',
      'Set SMTP_HOST, SMTP_USER, and SMTP_PASS in backend/.env to enable Gmail SMTP.'
    );
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !['', 'true', 'false'].includes(secureValue)) {
    throw emailError('EMAIL_SMTP_CONFIG_INVALID', 'SMTP_PORT or SMTP_SECURE is invalid. Use SMTP port 465 and SMTP_SECURE=true for Gmail.');
  }
  if (host === 'smtp.gmail.com' && (port !== 465 || !secure)) {
    throw emailError('EMAIL_SMTP_CONFIG_INVALID', 'Gmail SMTP must use smtp.gmail.com on port 465 with SMTP_SECURE=true.');
  }
  if (readEnv('SMTP_TLS_REJECT_UNAUTHORIZED').toLowerCase() === 'false') {
    throw emailError('EMAIL_SMTP_CONFIG_INVALID', 'SMTP certificate verification cannot be disabled. Remove SMTP_TLS_REJECT_UNAUTHORIZED=false.');
  }
  if (senderAddress(from) !== senderAddress(user)) {
    throw emailError('EMAIL_SMTP_FROM_MISMATCH', 'SMTP_FROM must use the same email address as SMTP_USER. Leave SMTP_FROM blank to send from SMTP_USER.');
  }

  return { host, port, secure, user, pass, from };
}

function isEmailConfigured() {
  const smtp = Boolean(readEnv('SMTP_HOST') && readEnv('SMTP_USER') && readEnv('SMTP_PASS'));
  return Boolean(readEnv('RESEND_API_KEY') || smtp);
}

function getSmtpDiagnostics() {
  const rawUser = String(process.env.SMTP_USER || '');
  const rawPass = String(process.env.SMTP_PASS || '');
  const explicitFrom = readEnv('SMTP_FROM');
  let smtp = null;
  let configErrorCode;
  let configErrorMessage;
  try {
    smtp = getSmtpConfig();
  } catch (error) {
    configErrorCode = error.code || 'EMAIL_SMTP_CONFIG_INVALID';
    configErrorMessage = error.message;
  }

  const host = readEnv('SMTP_HOST').toLowerCase();
  const port = Number.parseInt(readEnv('SMTP_PORT'), 10);
  const secureValue = readEnv('SMTP_SECURE').toLowerCase();
  const gmailSettingsValid = host === 'smtp.gmail.com' && port === 465 && secureValue === 'true';

  return {
    host: host || null,
    port: Number.isInteger(port) ? port : null,
    secure: smtp ? smtp.secure : secureValue === 'true',
    gmailSettingsValid,
    smtpUserConfigured: Boolean(rawUser.trim()),
    smtpUserHasOuterWhitespace: rawUser !== rawUser.trim(),
    smtpPasswordConfigured: Boolean(rawPass.trim()),
    smtpPasswordWhitespaceNormalized: Boolean(rawPass.trim() && rawPass.trim() !== rawPass.trim().replace(/\s+/g, '')),
    smtpFromSource: explicitFrom ? 'SMTP_FROM' : (rawUser.trim() ? 'SMTP_USER default' : 'missing'),
    smtpFromMatchesUser: smtp ? senderAddress(smtp.from) === senderAddress(smtp.user) : false,
    smtpConfigurationValid: Boolean(smtp),
    tlsCertificateVerification: true,
    ...(configErrorCode ? { configErrorCode, configErrorMessage } : {})
  };
}

function getSmtpTransporter() {
  if (smtpTransporter) return smtpTransporter;
  const smtp = getSmtpConfig();
  if (!smtp) {
    throw emailError('OTP_PROVIDER_NOT_CONFIGURED', 'Set SMTP_HOST, SMTP_USER, and a Google App Password in SMTP_PASS to enable Gmail email OTP.');
  }

  const nodemailer = require('nodemailer');
  smtpTransporter = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: { user: smtp.user, pass: smtp.pass },
    tls: { rejectUnauthorized: true },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000
  });
  return smtpTransporter;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

function createEmailHtml(otp, name) {
  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body { font-family: 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #030712; color: #f8fafc; margin: 0; padding: 24px; }
        .container { max-width: 520px; margin: 0 auto; background: #0f172a; border: 1px solid rgba(255,255,255,0.1); border-radius: 16px; padding: 32px; }
        .header { text-align: center; margin-bottom: 24px; }
        .logo-box { width: 56px; height: 56px; border-radius: 14px; background: linear-gradient(135deg, #6366f1, #a855f7); color: #fff; font-size: 28px; line-height: 56px; display: inline-block; margin-bottom: 12px; }
        .title { font-size: 22px; font-weight: 800; color: #ffffff; margin: 0 0 4px 0; }
        .tagline { font-size: 13px; color: #94a3b8; margin: 0; }
        .otp-badge { background: rgba(99, 102, 241, 0.15); border: 2px dashed #818cf8; border-radius: 12px; padding: 18px; text-align: center; margin: 24px 0; }
        .otp-code { font-size: 32px; font-weight: 900; letter-spacing: 8px; color: #a5b4fc; margin: 0; font-family: monospace; }
        .info-text { font-size: 14px; color: #cbd5e1; line-height: 1.6; margin: 0 0 16px 0; }
        .footer { font-size: 12px; color: #64748b; text-align: center; margin-top: 24px; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 16px; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <div class="logo-box">⚡</div>
          <h1 class="title">Habit Tracker</h1>
          <p class="tagline">Build better habits. Become a better you.</p>
        </div>
        <p class="info-text">Hello <strong>${escapeHtml(name || 'Habit Builder')}</strong>,</p>
        <p class="info-text">Your Habit Tracker verification code is:</p>
        <div class="otp-badge"><div class="otp-code">${escapeHtml(otp)}</div></div>
        <p class="info-text">This code expires in <strong>5 minutes</strong>. For your security, never share it with anyone.</p>
        <div class="footer">If you did not request this verification code, you can safely ignore this email.<br>
          © ${new Date().getFullYear()} Habit Tracker. All rights reserved.
        </div>
      </div>
    </body>
    </html>
  `;
}

async function sendEmailOtp(email, otp, name = '', expiryMs = 5 * 60 * 1000) {
  const recipient = String(email || '').trim().toLowerCase();
  if (!EMAIL_REGEX.test(recipient)) {
    const error = new Error('Enter a valid email address.');
    error.status = 400;
    error.code = 'INVALID_EMAIL';
    error.expose = true;
    throw error;
  }

  const resendApiKey = readEnv('RESEND_API_KEY');
  if (!isEmailConfigured()) {
    throw emailError('OTP_PROVIDER_NOT_CONFIGURED', 'Email OTP is not configured. Set Gmail SMTP credentials or a Resend API key in backend/.env.');
  }

  const html = createEmailHtml(otp, name);
  if (readEnv('SMTP_HOST') && readEnv('SMTP_USER') && readEnv('SMTP_PASS')) {
    try {
      const smtp = getSmtpConfig();
      const transporter = getSmtpTransporter();
      const info = await transporter.sendMail({
        from: smtp.from,
        to: recipient,
        subject: 'Habit Tracker - Your Verification Code',
        text: `Hello ${name || 'Habit Builder'},\n\nYour Habit Tracker verification code is: ${otp}\n\nThis code expires in ${Math.round(expiryMs / 60000)} minutes. Do not share it with anyone.`,
        html
      });
      const acceptedRecipients = Array.isArray(info.accepted) ? info.accepted : [];
      if (!acceptedRecipients.some(address => String(address).trim().toLowerCase() === recipient)) {
        throw emailError('EMAIL_DELIVERY_FAILED', 'Gmail did not accept the verification email for delivery.');
      }
      return { success: true, messageId: info.messageId };
    } catch (error) {
      throw normalizeEmailError(error, 'Gmail SMTP');
    }
  }

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendApiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: readEnv('EMAIL_FROM') || 'Habit Tracker <onboarding@resend.dev>',
        to: [recipient],
        subject: 'Habit Tracker - Your Verification Code',
        html
      })
    });
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw emailError('EMAIL_PROVIDER_AUTH_FAILED', 'The email provider rejected its API credential. Check the configured Resend API key.');
      }
      throw emailError('EMAIL_DELIVERY_FAILED', 'The email provider rejected delivery. Check the recipient and sender configuration.');
    }
    const data = await response.json();
    return { success: true, id: data.id };
  } catch (error) {
    throw normalizeEmailError(error, 'Email provider');
  }
}

async function verifyEmailTransport() {
  try {
    const transporter = getSmtpTransporter();
    await transporter.verify();
    return true;
  } catch (error) {
    throw normalizeEmailError(error, 'Gmail SMTP');
  }
}

async function sendSmtpDiagnosticEmail(recipient = '') {
  let smtp;
  try {
    smtp = getSmtpConfig();
  } catch (error) {
    throw normalizeEmailError(error, 'Gmail SMTP');
  }

  const target = String(recipient || smtp.user).trim().toLowerCase();
  if (target.length > 254 || !EMAIL_REGEX.test(target)) {
    const error = new Error('Provide a valid recipient email address for the SMTP test message.');
    error.status = 400;
    error.code = 'INVALID_EMAIL';
    error.expose = true;
    throw error;
  }

  try {
    const transporter = getSmtpTransporter();
    const info = await transporter.sendMail({
      from: smtp.from,
      to: target,
      subject: 'Habit Tracker SMTP diagnostic',
      text: 'This is a test message confirming that Habit Tracker can send email through its configured Gmail SMTP account. No verification code is included.'
    });
    if (!Array.isArray(info.accepted) || info.accepted.length === 0) {
      throw emailError('EMAIL_DELIVERY_FAILED', 'Gmail did not accept the SMTP diagnostic message for delivery.');
    }
    return { success: true, accepted: true };
  } catch (error) {
    throw normalizeEmailError(error, 'Gmail SMTP');
  }
}

function closeEmailTransport() {
  if (!smtpTransporter) return;
  smtpTransporter.close();
  smtpTransporter = undefined;
}

module.exports = {
  sendEmailOtp,
  isEmailConfigured,
  getSmtpDiagnostics,
  verifyEmailTransport,
  sendSmtpDiagnosticEmail,
  closeEmailTransport
};
