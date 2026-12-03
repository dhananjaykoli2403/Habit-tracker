const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '..', 'backend', '.env') });
const emailService = require('../backend/services/emailService');

async function checkSmtp() {
  try {
    console.log('SMTP configuration:', JSON.stringify(emailService.getSmtpDiagnostics()));
    await emailService.verifyEmailTransport();
    console.log('SMTP authentication and TLS verification succeeded. No email was sent.');
  } catch (error) {
    console.error(`SMTP verification failed (${error.code || 'EMAIL_SMTP_CHECK_FAILED'}): ${error.message}`);
    process.exitCode = 1;
  } finally {
    emailService.closeEmailTransport();
  }
}

checkSmtp();
