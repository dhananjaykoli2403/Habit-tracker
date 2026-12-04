# Production deployment

Use one Render Node web service for the application: Express serves the frontend at the service root and the REST API under `/api`. GitHub Pages can remain an optional static frontend; that copy continues to send API calls to the Render service. Supabase remains the PostgreSQL provider. Database and OTP credentials belong only in the Render service's private environment.

## Render setup

1. Keep the existing Supabase PostgreSQL project. Set the current Supabase pooler URL as `DATABASE_URL` in Render; do not provision or migrate to a second database for this deployment.
2. Create or update exactly one Node web service from this repository. Set the root directory to the repository root, the build command to `npm ci`, and the start command to `npm start`. Do not create a separate Render Static Site for the same frontend.
3. Set the health check path to `/api/health`. This endpoint checks PostgreSQL connectivity.
4. Add these private service environment values in Render:
   - `NODE_ENV=production`
   - `DATABASE_URL`: the current Supabase connection URL, with its exact pooler username and required TLS configuration.
   - `SESSION_SECRET`: a fresh random secret with at least 32 characters.
   - `OWNER_ACCESS_CODE`: a fresh random secret with at least 20 characters.
   - `CORS_ORIGINS=https://dhananjaykoli2403.github.io` if using the optional GitHub Pages frontend (origin only; no `/Habit-tracker/` path or slash at the end). The Render-hosted app uses same-origin API requests.
   - For Gmail email OTP, set `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_SECURE=true`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM` matching `SMTP_USER`. `SMTP_PASS` must be a Google App Password created by the account in `SMTP_USER`.
   - Alternatively, configure Resend or Twilio as the OTP provider.
   - Optionally `DB_POOL_MAX=10`; set this based on the database connection allowance if using more than one service instance.
5. Apply migrations before starting the new API version:

   ```sh
   npm run db:migrate
   ```

   Run this once from an environment with the service's `DATABASE_URL` (for example, a paid Render pre-deploy command set to `npm run db:migrate`, or a secured shell/one-off environment). Render's pre-deploy command runs before traffic is switched, but is only available on paid web services, private services, and background workers. For a free service, run the migration explicitly before deploying the backend version that requires the schema. Do not put database migration inside a frontend build. Render documents its [deployment/pre-deploy stages](https://render.com/docs/deploys).
6. Import legacy JSON records before cutover if they are needed. Keep a backup, inspect `npm run db:import-json:dry-run`, then run `npm run db:import-json` from a process that can access both the source files in `backend/data/` and `DATABASE_URL`. Alternatively, copy the backed-up JSON files into a secured temporary working checkout, import there, then remove that temporary copy. The importer will not erase those source files. Confirm identity conflicts have been reviewed.
7. Deploy and check both `https://<service>.onrender.com/` and `https://<service>.onrender.com/api/health`; the health response should include `database: "connected"`. Check `/api/profile` and `/api/habits` return HTTP 401 without a token. The API does not start if the database or schema is unavailable.
8. For optional GitHub Pages hosting, keep its exact origin in `CORS_ORIGINS` and confirm the Render API origin in `api-config.js`. Then run a smoke check with:

   ```sh
   BASE_URL=https://<service>.onrender.com SMOKE_CORS_ORIGIN=https://dhananjaykoli2403.github.io npm run smoke
   ```

   The smoke test does not send a real OTP or create an account. Complete end-to-end registration, profile edit, logout/login, habit, calendar, and chart checks with test accounts and valid provider credentials before directing users to the service.

Set environment values through the [Render environment settings](https://render.com/docs/configure-environment-variables), never in frontend code or Git. Keep PostgreSQL TLS verification enabled for Supabase and preserve the current CA configuration when the Supabase connection mode requires it.

## Data cutover notes

- The server now requires PostgreSQL and a completed migration. An old backend without `DATABASE_URL` will fail fast after this code is deployed; configure the database and migrate first.
- Existing JSON records keep their IDs and user-owned habit history through the importer. The original JSON files are unchanged.
- Imported email addresses are marked unverified. Old JWTs are not imported or accepted because sessions are now persisted for logout revocation; all users verify OTP again once after cutover.
- If the old Render service stores JSON on a persistent disk, retain and back up that disk until the database import is verified. If its filesystem was ephemeral, locate the most recent available JSON backup before cutover.
- Never run the importer with production credentials until the dry-run counts and source data have been checked. It does not overwrite existing database users, but reports identity conflicts for manual review.

## Frontend API configuration and local development

`api-config.js` uses the page's current origin for the unified local Express app and the Render-hosted app. Only the optional GitHub Pages frontend uses the configured Render API origin. Do not add `/api` to the base URL. The static frontend does not receive `DATABASE_URL`, provider credentials, or signing secrets. For local end-to-end checks, use the Docker Compose PostgreSQL service and open `http://localhost:3000`; do not start Live Server or Vite for the frontend. Same-origin Render requests do not require CORS, while the optional GitHub Pages origin must be allowed.
