const express = require('express');
const habitController = require('../controllers/habitController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();
router.use(requireAuth);

router.get('/habits', habitController.getHabits);
router.put('/habits', habitController.saveHabits);
router.post('/habits', habitController.createHabit);
router.put('/habits/:id', habitController.updateHabit);
router.delete('/habits/:id', habitController.archiveHabit);
router.post('/habits/:id/complete', habitController.completeHabit);
router.get('/habits/:id/logs', habitController.getHabitLogs);
router.get('/progress', habitController.getProgress);

module.exports = router;
