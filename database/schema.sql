-- Convenience entry point for psql. Prefer `npm run db:migrate` so the
-- migration ledger and advisory lock are maintained.
\ir migrations/001_initial_schema.sql
\ir migrations/002_seed_habit_templates.sql
\ir migrations/003_password_auth.sql
\ir migrations/004_google_auth.sql
