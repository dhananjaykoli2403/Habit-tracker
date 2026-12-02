const express = require('express');
const userController = require('../controllers/userController');
const { requireAuth, requireOwner } = require('../middleware/authMiddleware');
const rateLimit = require('../middleware/rateLimit');

const router = express.Router();
const sendOtpLimit = rateLimit(5, 15 * 60 * 1000, 'send-otp');
const verifyOtpLimit = rateLimit(10, 15 * 60 * 1000, 'verify-otp');

router.get('/me', requireAuth, userController.me);
router.get('/profile', requireAuth, userController.getProfile);
router.put('/profile', requireAuth, userController.updateProfile);
router.post('/profile/change-email', requireAuth, sendOtpLimit, userController.requestEmailChange);
router.post('/profile/change-email/verify', requireAuth, verifyOtpLimit, userController.verifyEmailChange);
router.get('/owner/stats', requireOwner, userController.ownerStats);

module.exports = router;
