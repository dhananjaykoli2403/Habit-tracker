const userService = require('../services/userService');

function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

async function getHabits(req, res, next) {
  try {
    const habits = await userService.getUserHabits(req.user.id);
    return res.status(200).json({ success: true, habits });
  } catch (error) { return next(error); }
}

async function saveHabits(req, res, next) {
  try {
    const habits = await userService.saveUserHabits(req.user.id, req.body && req.body.habits);
    return res.status(200).json({ success: true, habits });
  } catch (error) { return next(error); }
}

async function createHabit(req, res, next) {
  try {
    const habit = await userService.createHabit(req.user.id, req.body || {});
    return res.status(201).json({ success: true, habit });
  } catch (error) { return next(error); }
}

async function updateHabit(req, res, next) {
  try {
    const habit = await userService.updateHabit(req.user.id, req.params.id, req.body || {});
    if (!habit) return res.status(404).json({ success: false, message: 'Habit not found.' });
    return res.status(200).json({ success: true, habit });
  } catch (error) { return next(error); }
}

async function archiveHabit(req, res, next) {
  try {
    const archived = await userService.deleteHabit(req.user.id, req.params.id);
    if (!archived) return res.status(404).json({ success: false, message: 'Habit not found.' });
    return res.status(200).json({ success: true, message: 'Habit archived.' });
  } catch (error) { return next(error); }
}

async function completeHabit(req, res, next) {
  try {
    const date = req.body && req.body.date;
    if (!isIsoDate(date)) {
      return res.status(400).json({ success: false, message: 'Completion date must use YYYY-MM-DD.' });
    }
    const log = await userService.completeHabit(req.user.id, req.params.id, date);
    if (!log) return res.status(404).json({ success: false, message: 'Habit not found.' });
    return res.status(200).json({ success: true, log });
  } catch (error) { return next(error); }
}

async function getHabitLogs(req, res, next) {
  try {
    const { from, to } = req.query;
    if ((from && !isIsoDate(from)) || (to && !isIsoDate(to)) || (from && to && from > to)) {
      return res.status(400).json({ success: false, message: 'Log date range must use valid YYYY-MM-DD dates with from on or before to.' });
    }
    const logs = await userService.getHabitLogs(req.user.id, req.params.id, { from, to });
    if (!logs) return res.status(404).json({ success: false, message: 'Habit not found.' });
    return res.status(200).json({ success: true, logs });
  } catch (error) { return next(error); }
}

async function getProgress(req, res, next) {
  try {
    const progress = await userService.getProgress(req.user.id);
    return res.status(200).json({ success: true, progress });
  } catch (error) { return next(error); }
}

module.exports = { getHabits, saveHabits, createHabit, updateHabit, archiveHabit, completeHabit, getHabitLogs, getProgress };
