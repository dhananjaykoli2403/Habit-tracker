const express = require('express');
const habitController = require('../controllers/habitController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

router.get('/habits', requireAuth, habitController.getHabits);
router.put('/habits', requireAuth, habitController.saveHabits);
router.post('/habits', requireAuth, habitController.createHabit);
router.put('/habits/:id', requireAuth, habitController.updateHabit);
router.delete('/habits/:id', requireAuth, habitController.archiveHabit);
router.post('/habits/:id/complete', requireAuth, habitController.completeHabit);
router.get('/habits/:id/logs', requireAuth, habitController.getHabitLogs);
router.get('/progress', requireAuth, habitController.getProgress);

module.exports = router;
