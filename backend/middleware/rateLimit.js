const userService = require('../services/userService');

function rateLimit(maxRequests, windowMs, keyPrefix) {
  return async (req, res, next) => {
    try {
      const limit = await userService.consumeRateLimit(`${keyPrefix}:${req.ip}`, maxRequests, windowMs);
      if (!limit.allowed) {
        res.set('Retry-After', String(limit.retryAfterSeconds));
        return res.status(429).json({ success: false, message: 'Too many requests. Please try again later.' });
      }
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

module.exports = rateLimit;
