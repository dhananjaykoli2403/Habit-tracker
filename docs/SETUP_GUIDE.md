# Local setup

## Requirements

- Node.js 18 or newer and npm
- PostgreSQL 14 or newer, or Docker Desktop for the included local PostgreSQL 16 service
- An email or SMS provider to deliver real OTPs (Resend/SMTP for email or Twilio for SMS)

## Configure and start

From the project root:

```powershell
npm ci
Copy-Item backend/.env.example backend/.env
docker compose up -d postgres
```

Edit `backend/.env`. The example includes the local Docker `DATABASE_URL`; replace the placeholder `SESSION_SECRET` with at least 32 random characters and `OWNER_ACCESS_CODE` with at least 20 random characters. Add valid email or SMS provider credentials for OTP tests. Keep this file private and out of version control.

Generate a session secret in Node.js:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

Create the schema and starter template rows, then run the app:

```powershell
npm run db:migrate
npm start
```

Open `http://localhost:3000`. To stop the local database, use `docker compose down`; its named volume retains data. `docker compose down -v` deletes that local database volume.

If using an existing PostgreSQL server, set `DATABASE_URL` to its connection URL and configure TLS appropriately. The Compose trust-auth setup is only for a local loopback development database.

## Importing the legacy local JSON data

The app's prior local storage files are ignored at `backend/data/users.json`, `user_habits.json`, and `otp_records.json`. Keep a backup and inspect the dry-run report before import:

```powershell
npm run db:import-json:dry-run
npm run db:import-json
```

This imports records transactionally and does not remove or rewrite the JSON files. It preserves matching user/habit IDs, skips identities that conflict with another PostgreSQL user, and deliberately marks imported emails unverified. Existing sessions are not migrated; users sign in again with OTP.

## Checks

```powershell
npm run check
npm run db:import-json:dry-run
npm run smoke
```

The API smoke test targets `BASE_URL` (default `http://127.0.0.1:3000`) and makes read-only/error-path requests. Run it from a second terminal after starting the unified Express application. Account registration, valid login, profile persistence, habit tracking, and actual OTP delivery require test credentials and a configured OTP provider; do not use production user accounts for these manual end-to-end checks.

See [`DATABASE.md`](DATABASE.md) for schema details and [`PRODUCTION_DEPLOYMENT.md`](PRODUCTION_DEPLOYMENT.md) for Render and GitHub Pages deployment.
