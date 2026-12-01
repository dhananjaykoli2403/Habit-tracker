# Production deployment

GitHub Pages serves the static frontend only. It cannot run this project's Node.js API. The frontend's production API origin is configured in `api-config.js` as `https://habit-tracker-4wo6.onrender.com`; localhost continues to use port 3000.

## Frontend API configuration

`api-config.js` keeps the local and production API destinations separate:

- Localhost and `127.0.0.1` use `http://<current-host>:3000`.
- Other hosts use `productionApiBaseUrl`.

If the backend URL changes, update `productionApiBaseUrl` to the new backend origin, with no `/api` suffix. For example:

```js
const productionApiBaseUrl = 'https://your-service.example.com';
```

The frontend appends its existing paths, including `/api/auth/send-otp`, `/api/auth/resend-otp`, `/api/auth/verify-otp`, `/api/owner/login`, `/api/owner/stats`, and `/api/habits`. Do not put SMTP credentials, provider keys, or session secrets in this file.

## Example: deploy the backend on Render

1. In Render, create **New > Web Service** and connect this GitHub repository.
2. Leave **Root Directory** empty. Set **Build Command** to `npm ci` and **Start Command** to `npm start`.
3. Set the health check path to `/api/health` if the service setup offers that field.
4. Add these environment variables in the service dashboard:
   - `NODE_ENV=production`
   - `SESSION_SECRET`: a newly generated random value of at least 32 characters.
   - `OWNER_ACCESS_CODE`: a newly generated value of at least 20 characters.
   - Set `CORS_ORIGINS=https://dhananjaykoli2403.github.io`. Use the origin only; do not include `/Habit-tracker/` or a trailing slash. Add any custom Pages origin as a comma-separated entry.
   - Configure one email provider as described below.
5. This app stores users, habits, and pending OTP records under `server/data`. Render's default filesystem is ephemeral. On a plan that supports persistent disks, attach a disk mounted at `/opt/render/project/src/server/data`. Keep the service at one instance. A database-backed storage migration is needed before scaling to multiple instances.
6. Deploy the service and wait for it to become healthy. Open `https://<service>.onrender.com/api/health`; it should return JSON. Its `emailConfigured` field must be `true` before email OTP can be sent.
7. Confirm the deployed Render origin matches `productionApiBaseUrl` in `api-config.js`; if it does, commit and publish the frontend change through GitHub Pages.
8. Before testing OTP delivery, run `BASE_URL=https://habit-tracker-4wo6.onrender.com SMOKE_CORS_ORIGIN=https://dhananjaykoli2403.github.io npm run smoke`. It verifies the Pages origin, preflight method and headers, and OTP endpoint JSON responses without sending an OTP. Then use a test email address to verify actual delivery from the Pages site.

Render's Node service setup, environment variables, and persistent disk requirements are documented in [Render's Express deployment guide](https://render.com/docs/deploy-node-express-app), [environment variable guide](https://render.com/docs/configure-environment-variables), and [persistent disk guide](https://render.com/docs/disks).

## Email provider settings

Configure these on the backend host, never in frontend JavaScript or GitHub Pages:

- For SMTP, set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, and `EMAIL_FROM`. Port 587 normally uses `SMTP_SECURE=false`; port 465 uses `SMTP_SECURE=true`.
- Or use Resend by setting `RESEND_API_KEY` and a verified `EMAIL_FROM` sender.

The application prefers SMTP when all SMTP fields are present and otherwise uses Resend. `SESSION_SECRET` and provider credentials must be newly entered as private host environment variables. Never copy a committed example or local credential into frontend configuration.

## Local development

The local API remains `http://localhost:3000`. Running `npm start` serves both the frontend and backend on one origin. If the frontend is served separately from `localhost` or `127.0.0.1` (for example, by Live Server), the API config still points to port 3000 and the backend's development CORS allowlist includes ports 5173 and 5500.

Production requests must use HTTPS, and the exact frontend origin must be present in the backend's comma-separated `CORS_ORIGINS` value. A browser preflight must return the exact `Access-Control-Allow-Origin`, `POST`, and `Content-Type` (plus `Authorization` for authenticated calls). The backend returns JSON for unknown API routes and request errors, including malformed JSON.
