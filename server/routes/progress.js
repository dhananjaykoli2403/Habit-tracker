const express = require('express');
const userService = require('../services/userService');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.get('/progress', requireAuth, async (req, res, next) => {
  try {
    const progress = await userService.getProgress(req.user.id);
    return res.status(200).json({ success: true, progress });
  } catch (error) { return next(error); }
});

module.exports = router;
