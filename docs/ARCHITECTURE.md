# Architecture

## Request flow

`server/server.js` loads local environment settings, configures Express and CORS, and mounts the API routers. In local development it also serves the static frontend. The browser app is `index.html` with styles in `style.css`; `api-config.js` routes local requests to `localhost:3000` and production requests to the separately deployed backend. GitHub Pages hosts only the static frontend.

```text
Browser (index.html, style.css, api-config.js)
  ├─ POST /api/send-otp and /api/verify-otp ──> routes/auth.js ──> services/otpService.js
  ├─ Bearer token checks ──> middleware/auth.js
  ├─ /api/profile ──> routes/auth.js ──> services/userService.js (current user's existing record)
  ├─ /api/habits ──> routes/habits.js ──> services/userService.js
  └─ /api/owner/stats ──> routes/auth.js ──> services/userService.js
                                                        └─ server/data/*.json
```

## Modules

- `server/routes/` validates requests and returns API responses.
- `server/services/otpService.js` generates and verifies OTPs, calls configured providers, and signs time limited HMAC tokens.
- `server/services/userService.js` stores profiles and per-user habit lists in JSON files.
- `server/middleware/auth.js` verifies bearer tokens and gates owner-only routes.
- `index.html` contains the dashboard UI, navigation, habit engine, charts, and local cache synchronization; `profile.js` renders and edits the authenticated user's profile.

OTP challenges, user profiles, and habit data are stored as JSON files in `server/data`; request rate limits are in process memory and reset when the process restarts. Production hosting must preserve `server/data` on a persistent disk and run a single backend instance. Session tokens expire after 30 days; logout removes them from browser session storage and does not maintain a server revocation list.
