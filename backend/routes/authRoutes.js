const express = require('express');
const authController = require('../controllers/authController');
const { requireAuth } = require('../middleware/authMiddleware');
const rateLimit = require('../middleware/rateLimit');

const router = express.Router();
const sendOtpLimit = rateLimit(5, 15 * 60 * 1000, 'send-otp');
const verifyOtpLimit = rateLimit(10, 15 * 60 * 1000, 'verify-otp');
const ownerLoginLimit = rateLimit(5, 15 * 60 * 1000, 'owner-login');

router.get('/health', authController.health);
router.post('/auth/send-otp', sendOtpLimit, authController.sendOtp);
router.post('/auth/register', sendOtpLimit, authController.sendOtp);
router.post('/auth/login', sendOtpLimit, authController.loginOtp);
router.post('/auth/resend-otp', sendOtpLimit, authController.resendOtp);
router.post('/auth/verify-otp', verifyOtpLimit, authController.verifyOtp);

// Backward-compatible aliases used by older clients.
router.post('/send-otp', sendOtpLimit, authController.sendOtp);
router.post('/resend-otp', sendOtpLimit, authController.resendOtp);
router.post('/verify-otp', verifyOtpLimit, authController.verifyOtp);

router.post('/owner/login', ownerLoginLimit, authController.ownerLogin);
router.post('/logout', requireAuth, authController.logout);

module.exports = router;
