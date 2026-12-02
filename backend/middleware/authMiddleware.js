/**
 * ============================================================================
 * Habit Tracker - Authentication Middleware
 *
 * Validates session tokens and attaches user information to incoming requests.
 * ============================================================================
 */

const { verifySessionToken } = require('../services/otpService');

function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      authenticated: false,
      message: 'Authentication required. No session token provided.'
    });
  }

  const token = authHeader.split(' ')[1];
  const user = verifySessionToken(token);

  if (!user) {
    return res.status(401).json({
      success: false,
      authenticated: false,
      message: 'Invalid or expired session. Please log in again.'
    });
  }

  if (!user.jti) {
    return res.status(401).json({ success: false, authenticated: false, message: 'Session expired during the security update. Please verify your OTP again.' });
  }

  const userService = require('../services/userService');
  userService.isSessionActive({ sessionId: user.jti, userId: user.id, role: user.role || 'user' })
    .then(active => {
      if (!active) {
        return res.status(401).json({ success: false, authenticated: false, message: 'Invalid or revoked session. Please log in again.' });
      }
      req.user = user;
      next();
    })
    .catch(next);
}

function requireOwner(req, res, next) {
  return requireAuth(req, res, () => {
    if (req.user.role !== 'owner') {
      return res.status(403).json({ success: false, message: 'Owner access is required.' });
    }
    next();
  });
}

module.exports = {
  requireAuth,
  requireOwner
};
