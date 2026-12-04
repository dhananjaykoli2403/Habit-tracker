const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '..', 'backend', '.env') });
const emailService = require('../backend/services/emailService');

async function checkSmtp() {
  const args = process.argv.slice(2);
  const sendTest = args[0] === '--send-test';
  if (args.length > (sendTest ? 2 : 0) || (args.length && !sendTest)) {
    console.error('Usage: npm run email:check -- [--send-test [recipient@example.com]]');
    process.exitCode = 2;
    return;
  }

  try {
    console.log('SMTP configuration:', JSON.stringify(emailService.getSmtpDiagnostics()));
    await emailService.verifyEmailTransport();
    console.log('SMTP authentication and TLS verification succeeded.');
    if (sendTest) {
      const result = await emailService.sendSmtpDiagnosticEmail(args[1] || '');
      if (result.success && result.accepted) {
        console.log('Gmail accepted the SMTP diagnostic email for delivery.');
      } else {
        throw Object.assign(new Error('Gmail did not accept the SMTP diagnostic email for delivery.'), {
          code: 'EMAIL_DELIVERY_FAILED'
        });
      }
    } else {
      console.log('No email was sent. Use --send-test to send a test message to SMTP_USER or a specified recipient.');
    }
  } catch (error) {
    console.error(`SMTP verification failed (${error.code || 'EMAIL_SMTP_CHECK_FAILED'}): ${error.message}`);
    process.exitCode = 1;
  } finally {
    emailService.closeEmailTransport();
  }
}

checkSmtp();
