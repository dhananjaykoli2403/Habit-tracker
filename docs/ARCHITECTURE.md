# Application architecture

## Request and data flow

```mermaid
flowchart LR
  browser[GitHub Pages or local browser]
  api[Express API]
  auth[OTP and session services]
  habits[Habit and progress routes]
  pg[(PostgreSQL)]
  mail[Email or SMS provider]
  browser -->|HTTPS and bearer token| api
  api --> auth
  api --> habits
  auth --> pg
  habits --> pg
  auth --> mail
```

The frontend remains a static single-page app (`index.html`, `style.css`, `api-config.js`, and `profile.js`). GitHub Pages serves the production frontend. `server/server.js` serves that same frontend locally and runs the Express API in production. No framework or frontend build step is required. Existing OTP routes and full-state `GET/PUT /api/habits` endpoints remain compatible; additive CRUD, progress, profile, and email verification endpoints use the same user identity and database.

## Backend modules

- `server/routes/auth.js` handles OTP registration/login aliases, profile read/update, verified email changes, owner login, and logout.
- `server/routes/habits.js` scopes habit reads/writes, logs, archive, and completion to the token user.
- `server/routes/progress.js` computes the authenticated user's summary from `habit_logs`.
- `server/middleware/auth.js` verifies the HMAC token, then checks the matching persisted session is live and belongs to the token user.
- `server/services/otpService.js` delivers and verifies codes and creates signed sessions.
- `server/services/userService.js` is the PostgreSQL repository for users, profiles, habits, logs, OTP challenges, sessions, and shared limits.
- `database/connection.js` owns the lazy `pg` pool and transaction helper; `database/migrate.js` executes ordered migrations under an advisory lock.
- `database/import-json.js` imports legacy records without modifying their JSON source files.

## Authentication and authorization

The existing 6-digit OTP flow is retained. Codes are generated cryptographically. Custom OTPs are HMAC-hashed with a random salt before persistence; Twilio Verify remains the SMS verifier when configured. Attempts, resend cooldowns, and rate limits are backed by PostgreSQL so multiple API instances share the limits. Email changes use a challenge bound to both the requested email and the authenticated user ID; only the authenticated verify route can consume that challenge and update the email.

After verification, the API issues the existing signed HMAC session token with a random session ID (`jti`) and a 30-day expiry. `user_sessions` makes logout revocable and confirms the session's user ID and role on each protected request. Existing tokens without the persisted session ID are rejected after deployment; a one-time OTP login is needed after the security update. User records and habits are retained.

Profile and habit routes derive ownership from the verified token, never from a body-supplied user ID. Foreign keys and owner-scoped SQL add database enforcement. Public responses exclude password fields, OTP hashes, salts, raw provider responses, and session records.

## Runtime and deployment assumptions

Node.js 18+, Express 4, and PostgreSQL are required. `DATABASE_URL` must point to a migrated PostgreSQL database before the API starts. The static frontend continues to work on localhost and GitHub Pages; `CORS_ORIGINS` controls cross-origin API requests. Production must use HTTPS and private environment variables for database, OTP, and signing credentials. See [`PRODUCTION_DEPLOYMENT.md`](PRODUCTION_DEPLOYMENT.md) and [`DATABASE.md`](DATABASE.md).

The API uses a bounded `pg` pool and stateless service processes. Database-backed records survive restarts and multiple instances. Choose pool size to fit the database connection limit; consider the database provider's pooling URL if operating at larger scale. Run migrations as a deployment step before switching traffic, and take a backup before importing legacy records.
