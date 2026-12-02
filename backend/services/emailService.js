/** Email OTP delivery through SMTP or Resend. */
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

function isEmailConfigured() {
  const resendKey = process.env.RESEND_API_KEY;
  const smtpHost = process.env.SMTP_HOST;
  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;
  return Boolean(resendKey || (smtpHost && smtpUser && smtpPass));
}

async function sendEmailOtp(email, otp, name = '', expiryMs = 5 * 60 * 1000) {
  const resendApiKey = process.env.RESEND_API_KEY;
  const emailFrom = process.env.EMAIL_FROM || 'Habit Tracker <onboarding@resend.dev>';
  const smtpHost = process.env.SMTP_HOST;
  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;

  if (!isEmailConfigured()) {
    const error = new Error('OTP service is not configured. Please add your Resend API key or SMTP settings in backend/.env.');
    error.status = 503;
    error.code = 'OTP_PROVIDER_NOT_CONFIGURED';
    throw error;
  }

  const htmlContent = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body { font-family: 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #030712; color: #f8fafc; margin: 0; padding: 24px; }
        .container { max-width: 520px; margin: 0 auto; background: #0f172a; border: 1px solid rgba(255,255,255,0.1); border-radius: 16px; padding: 32px; box-shadow: 0 12px 32px rgba(0,0,0,0.5); }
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
        <div class="otp-badge">
          <div class="otp-code">${otp}</div>
        </div>
        <p class="info-text">⏱️ This code expires in <strong>5 minutes</strong>. For your security, never share this code with anyone.</p>
        <div class="footer">
          If you did not request this verification code, you can safely ignore this email.<br>
          © ${new Date().getFullYear()} Habit Tracker. All rights reserved.
        </div>
      </div>
    </body>
    </html>
  `;

  // 1. Nodemailer SMTP (Primary)
  if (smtpHost && smtpUser && smtpPass) {
    const nodemailer = require('nodemailer');
    const smtpPort = parseInt(process.env.SMTP_PORT, 10) || 587;
    const smtpSecure = process.env.SMTP_SECURE === 'true' || smtpPort === 465;
    const transporterOptions = {
      host: smtpHost,
      port: smtpPort,
      secure: smtpSecure,
      auth: { user: smtpUser, pass: smtpPass }
    };
    if (process.env.SMTP_TLS_REJECT_UNAUTHORIZED === 'false') {
      transporterOptions.tls = { rejectUnauthorized: false };
    }
    const transporter = nodemailer.createTransport(transporterOptions);

    const info = await transporter.sendMail({
      from: emailFrom || smtpUser,
      to: email,
      subject: 'Habit Tracker - Your Verification Code',
      text: `Hello ${name || 'Habit Builder'},\n\nYour Habit Tracker verification code is: ${otp}\n\nThis code expires in ${Math.round(expiryMs / 60000)} minutes. Do not share it with anyone.`,
      html: htmlContent
    });

    return { success: true, messageId: info.messageId };
  }

  // 2. Resend API (Fallback)
  if (resendApiKey) {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: emailFrom,
        to: [email],
        subject: 'Habit Tracker - Your Verification Code',
        html: htmlContent
      })
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || `Resend API error ${response.status}`);
    }
    return { success: true, id: data.id };
  }
}

module.exports = { sendEmailOtp, isEmailConfigured };
