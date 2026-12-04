# Application architecture

## Project boundaries

The frontend is a static app under `frontend/`. One Express process in `backend/server.js` serves its HTML, CSS, and JavaScript alongside REST routes under `/api`, both locally and on Render. The root `index.html` redirect and `frontend/` directory remain available for optional GitHub Pages hosting; that static copy calls the Render API. Database schema and import tooling remain in the root `database/` directory. Root `package.json` is the only application start point, while `backend/package.json` owns API dependencies.

```mermaid
flowchart LR
  browser[Local browser, Render browser, or optional GitHub Pages]
  express[One Express web service]
  static[Frontend static assets]
  routes[Backend REST routes]
  controllers[Domain controllers]
  services[Authentication and email services]
  models[PostgreSQL models]
  pg[(PostgreSQL)]
  provider[Email or SMS provider]
  browser -->|Local/Render same origin; Pages uses Render origin| express
  express --> static
  express --> routes
  routes --> controllers
  controllers --> services
  controllers --> models
  services --> models
  services --> provider
  models --> pg
```

## Backend modules

- `backend/server.js` loads private environment settings, creates the Express app, mounts API routes, and serves static frontend files.
- `backend/routes/` maps REST paths to middleware and controller methods. Legacy OTP aliases and full-state `GET/PUT /api/habits` remain available.
- `backend/controllers/` separates authentication, account/profile, and habit/progress request handling.
- `backend/middleware/` provides bearer-token/session checks, owner authorization, shared database-backed rate limits, and safe API errors.
- `backend/services/otpService.js` handles OTP generation and verification plus signed session creation. `emailService.js` contains SMTP and Resend delivery. `userService.js` is the shared facade used by controllers.
- `backend/models/` contains SQL persistence by domain: `userModel.js`, `habitModel.js`, and `authModel.js`.
- `backend/config/database.js` owns the `pg` pool and transaction helper.
- `database/migrations/` contains ordered SQL migrations; `database/migrate.js` applies them under an advisory lock.
- `database/import-json.js` imports existing JSON records without modifying its input files.

## API organization

`authRoutes.js` serves OTP registration/login, verification, legacy aliases, owner login, and logout. `userRoutes.js` serves `/api/me`, `/api/profile`, verified email change, and owner dashboard statistics. `habitRoutes.js` serves habits, completion history, and `/api/progress`. Profile and habit operations derive the owner ID from the verified token, not client-supplied IDs.

## Authentication and data boundaries

The existing OTP flow remains intact. OTP hashes, expiry, and attempts are stored in PostgreSQL; raw codes are never persisted. Signed sessions include a persisted session ID and are checked on protected requests. Logout revokes that database session. Email changes require an authenticated, user-bound OTP challenge.

SQL queries use parameterized values, owner IDs, and foreign keys. A composite `(habit_id, user_id)` foreign key prevents cross-user habit logs. `user_profiles` is one-to-one with users; the user ID primary key prevents duplicate profile rows. See [`DATABASE.md`](DATABASE.md) for schema details.

## Run and deploy

Use Node.js 18+, `npm ci` at the repository root, and start exactly one process with `npm start` or `npm run dev`. Local startup loads `backend/.env`; production uses the Render web service's private environment variables. The server requires a reachable, migrated PostgreSQL database. `frontend/api-config.js` uses the current Express origin locally and on Render. The optional GitHub Pages copy continues to use the Render API origin. See [`SETUP_GUIDE.md`](SETUP_GUIDE.md) and [`PRODUCTION_DEPLOYMENT.md`](PRODUCTION_DEPLOYMENT.md).
