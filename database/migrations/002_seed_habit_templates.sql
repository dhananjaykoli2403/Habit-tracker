INSERT INTO habit_templates (template_key, habit_name, category, frequency, goal, position, enabled)
VALUES
  ('read-20-pages', 'Read 20 Pages', 'Learning', 'Daily', 'Expand knowledge daily', 1, TRUE),
  ('morning-meditation', 'Morning Meditation (10 min)', 'Mindfulness', 'Daily', 'Calm and focused start', 2, TRUE),
  ('drink-3l-water', 'Drink 3L Water', 'Health', 'Daily', 'Stay properly hydrated', 3, TRUE),
  ('workout-30-minutes', '30-Minute Workout', 'Health', 'Daily', 'Daily physical strength', 4, TRUE)
ON CONFLICT (template_key) DO UPDATE SET
  habit_name = EXCLUDED.habit_name,
  category = EXCLUDED.category,
  frequency = EXCLUDED.frequency,
  goal = EXCLUDED.goal,
  position = EXCLUDED.position,
  enabled = EXCLUDED.enabled;
