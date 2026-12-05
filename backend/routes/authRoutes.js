const express = require('express');
const authController = require('../controllers/authController');
const { requireAuth } = require('../middleware/authMiddleware');
const rateLimit = require('../middleware/rateLimit');

const router = express.Router();
const sendOtpLimit = rateLimit(5, 15 * 60 * 1000, 'send-otp');
const verifyOtpLimit = rateLimit(10, 15 * 60 * 1000, 'verify-otp');
const ownerLoginLimit = rateLimit(5, 15 * 60 * 1000, 'owner-login');
const registrationLimit = rateLimit(5, 60 * 60 * 1000, 'register');
const passwordLoginLimit = rateLimit(5, 15 * 60 * 1000, 'password-login');
const passwordRecoveryLimit = rateLimit(5, 60 * 60 * 1000, 'password-recovery');
const passwordChangeLimit = rateLimit(5, 15 * 60 * 1000, 'password-change');
const googleLoginLimit = rateLimit(10, 15 * 60 * 1000, 'google-login');

router.get('/health', authController.health);
router.get('/auth/google/config', authController.googleConfig);
router.post('/auth/google', googleLoginLimit, authController.googleLogin);
router.post('/auth/send-otp', sendOtpLimit, authController.sendOtp);
router.post('/auth/register', registrationLimit, authController.register);
router.post('/auth/login', passwordLoginLimit, authController.login);
router.post('/auth/login-otp', sendOtpLimit, authController.loginOtp);
router.post('/auth/resend-otp', sendOtpLimit, authController.resendOtp);
router.post('/auth/verify-otp', verifyOtpLimit, authController.verifyOtp);
router.post('/auth/forgot-password', passwordRecoveryLimit, authController.forgotPassword);
router.post('/auth/reset-password', verifyOtpLimit, authController.resetPassword);
router.post('/auth/change-password', requireAuth, passwordChangeLimit, authController.changePassword);
router.get('/auth/me', requireAuth, authController.currentUser);
router.post('/auth/logout', requireAuth, authController.logout);

// Backward-compatible aliases used by older clients.
router.post('/send-otp', sendOtpLimit, authController.sendOtp);
router.post('/resend-otp', sendOtpLimit, authController.resendOtp);
router.post('/verify-otp', verifyOtpLimit, authController.verifyOtp);

router.post('/owner/login', ownerLoginLimit, authController.ownerLogin);
router.post('/logout', requireAuth, authController.logout);

module.exports = router;
