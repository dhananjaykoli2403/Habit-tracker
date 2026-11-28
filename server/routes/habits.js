/**
 * ============================================================================
 * Habit Tracker - Habits API Routes (Per-User Isolated)
 *
 * Endpoints:
 * - GET /api/habits : Retrieve isolated habits for the authenticated user
 * - PUT /api/habits : Save isolated habits for the authenticated user
 * ============================================================================
 */

const express = require('express');
const router = express.Router();
const userService = require('../services/userService');
const { requireAuth } = require('../middleware/auth');

/**
 * Get Habits for Current User
 * GET /api/habits
 */
router.get('/', requireAuth, (req, res) => {
  try {
    const userId = req.user.id;
    if (!userId) {
      return res.status(400).json({ success: false, message: 'Invalid user session' });
    }
    const habits = userService.getUserHabits(userId);
    return res.status(200).json({ success: true, habits });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Failed to load habits: ' + err.message });
  }
});

/**
 * Save Habits for Current User
 * PUT /api/habits
 */
router.put('/', requireAuth, (req, res) => {
  try {
    const userId = req.user.id;
    if (!userId) {
      return res.status(400).json({ success: false, message: 'Invalid user session' });
    }
    const { habits } = req.body;
    if (!Array.isArray(habits)) {
      return res.status(400).json({ success: false, message: 'Habits must be an array' });
    }

    const savedHabits = userService.saveUserHabits(userId, habits);
    return res.status(200).json({ success: true, habits: savedHabits });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Failed to save habits: ' + err.message });
  }
});

module.exports = router;
