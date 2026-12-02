# Production deployment

GitHub Pages continues to host the static frontend. The Express service and PostgreSQL run on Render. The frontend API origin remains configured in `api-config.js`; database credentials and OTP/secrets belong only in the backend environment.

## Render setup

1. Create a Render PostgreSQL database in the same region as the web service. Set a backup/retention policy appropriate to the app's data.
2. Create or update the Node web service from this repository. Use the repository root, build command `npm ci`, and start command `npm start`.
3. Set the health check path to `/api/health`. This endpoint checks PostgreSQL connectivity.
4. Add these private service environment values in Render:
   - `NODE_ENV=production`
   - `DATABASE_URL`: the database's **internal** URL when the service and database share a Render region/workspace.
   - `SESSION_SECRET`: a fresh random secret with at least 32 characters.
   - `OWNER_ACCESS_CODE`: a fresh random secret with at least 20 characters.
   - `CORS_ORIGINS=https://dhananjaykoli2403.github.io` (origin only; no `/Habit-tracker/` path or slash at the end).
   - Credentials for at least one OTP provider (Twilio SMS, Resend email, or SMTP).
   - Optionally `DB_POOL_MAX=10`; set this based on the database connection allowance if using more than one service instance.
5. Apply migrations before starting the new API version:

   ```sh
   npm run db:migrate
   ```

   Run this once from an environment with the service's `DATABASE_URL` (for example, a paid Render pre-deploy command set to `npm run db:migrate`, or a secured shell/one-off environment). Render's pre-deploy command runs before traffic is switched, but is only available on paid web services, private services, and background workers. For a free service, run the migration explicitly before deploying the backend version that requires the schema. Do not put database migration inside a frontend build. Render documents its [deployment/pre-deploy stages](https://render.com/docs/deploys).
6. Import legacy JSON records before cutover if they are needed. Keep a backup, inspect `npm run db:import-json:dry-run`, then run `npm run db:import-json` from a process that can access both the source files in `backend/data/` and `DATABASE_URL`. Alternatively, copy the backed-up JSON files into a secured temporary working checkout, import there, then remove that temporary copy. The importer will not erase those source files. Confirm identity conflicts have been reviewed.
7. Deploy and check `https://<service>.onrender.com/api/health`; success includes `database: "connected"`. Check `/api/profile` and `/api/habits` return HTTP 401 without a token. The API does not start if the database or schema is unavailable.
8. Confirm the service URL matches `productionApiBaseUrl` in `api-config.js`. Set `CORS_ORIGINS` to the exact GitHub Pages origin. Then run a smoke check with:

   ```sh
   BASE_URL=https://<service>.onrender.com SMOKE_CORS_ORIGIN=https://dhananjaykoli2403.github.io npm run smoke
   ```

   The smoke test does not send a real OTP or create an account. Complete end-to-end registration, profile edit, logout/login, habit, calendar, and chart checks with test accounts and valid provider credentials before directing users to the service.

For Render services in the same region, use the internal database URL. An external database URL is for connections outside Render and requires TLS; Render lists the internal/external URL use cases in its [PostgreSQL connection guide](https://render.com/docs/postgresql-creating-connecting). Set environment values through the [Render environment settings](https://render.com/docs/configure-environment-variables), never in frontend code or Git.

## Data cutover notes

- The server now requires PostgreSQL and a completed migration. An old backend without `DATABASE_URL` will fail fast after this code is deployed; configure the database and migrate first.
- Existing JSON records keep their IDs and user-owned habit history through the importer. The original JSON files are unchanged.
- Imported email addresses are marked unverified. Old JWTs are not imported or accepted because sessions are now persisted for logout revocation; all users verify OTP again once after cutover.
- If the old Render service stores JSON on a persistent disk, retain and back up that disk until the database import is verified. If its filesystem was ephemeral, locate the most recent available JSON backup before cutover.
- Never run the importer with production credentials until the dry-run counts and source data have been checked. It does not overwrite existing database users, but reports identity conflicts for manual review.

## Frontend API configuration and local development

`api-config.js` routes localhost to `http://<current-host>:3000` and other hosts to the configured production API origin. Do not add `/api` to the base URL. The static frontend does not receive `DATABASE_URL`, provider credentials, or signing secrets. For local end-to-end checks, use the Docker Compose PostgreSQL service and `http://localhost:3000`; production browser requests use HTTPS and the exact allowlisted origin.
