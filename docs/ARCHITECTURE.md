# Architecture

## Request flow

`server/server.js` loads local environment settings, configures Express and same-origin CORS, mounts API routers, and serves the static frontend. The browser app is `index.html` with styles in `style.css`; its UI and habit calculations run in the browser.

```text
Browser (index.html, style.css)
  ├─ POST /api/send-otp and /api/verify-otp ──> routes/auth.js ──> services/otpService.js
  ├─ Bearer token checks ──> middleware/auth.js
  ├─ /api/habits ──> routes/habits.js ──> services/userService.js
  └─ /api/owner/stats ──> routes/auth.js ──> services/userService.js
                                                        └─ server/data/*.json
```

## Modules

- `server/routes/` validates requests and returns API responses.
- `server/services/otpService.js` generates and verifies OTPs, calls configured providers, and signs time limited HMAC tokens.
- `server/services/userService.js` stores profiles and per-user habit lists in JSON files.
- `server/middleware/auth.js` verifies bearer tokens and gates owner-only routes.
- `index.html` contains the current UI, navigation, habit engine, charts, and local cache synchronization.

OTP challenges and API rate limit counters are in memory. They reset when the process restarts. Session tokens expire after 30 days; logout removes them from browser session storage and does not maintain a server revocation list.
