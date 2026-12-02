# API documentation

The server listens on `PORT` (3000 by default) and serves the frontend and JSON API from the same origin during local development. In production, GitHub Pages serves the frontend and `api-config.js` points API requests to the separately deployed Node.js service.

All JSON request bodies use `Content-Type: application/json`. Protected routes require `Authorization: Bearer <token>`.

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/api/health` | Public | Health check |
| POST | `/api/send-otp` | Public, rate limited | Send a real OTP by SMS or email |
| POST | `/api/verify-otp` | Public, rate limited | Verify OTP and issue a signed user token |
| POST | `/api/auth/send-otp` | Public, rate limited | Auth-prefixed alias used by the frontend |
| POST | `/api/auth/resend-otp` | Public, rate limited | Auth-prefixed resend route used by the frontend |
| POST | `/api/auth/verify-otp` | Public, rate limited | Auth-prefixed verification route used by the frontend |
| GET | `/api/me` | User or owner | Return the current profile, refreshed from persisted user data when available |
| GET | `/api/profile` | Authenticated user | Read the authenticated user's persisted profile |
| PUT | `/api/profile` | Authenticated user | Update the authenticated user's name, age, mobile number, and profile picture |
| POST | `/api/logout` | User or owner | Client-side token logout acknowledgement |
| POST | `/api/owner/login` | Public, rate limited | Exchange `OWNER_ACCESS_CODE` for an owner token |
| GET | `/api/owner/stats` | Owner | Return aggregate owner statistics |
| GET | `/api/habits` | User or owner | Read habits belonging to the token user |
| PUT | `/api/habits` | User or owner | Replace habits belonging to the token user |

## Request and response examples

`POST /api/send-otp`

```json
{
  "method": "mobile",
  "mobile": "9876543210",
  "name": "Example Member",
  "age": 24,
  "email": "member@example.com",
  "type": "signup"
}
```

Successful send response:

```json
{ "success": true, "message": "OTP sent successfully", "maskedTarget": "******3210", "method": "mobile" }
```

`POST /api/verify-otp` accepts `method`, `mobile` or `email`, and the six digit `otp`, plus the signup profile fields. On success it returns `{ "success": true, "authenticated": true, "token": "…", "user": { "id": "…", "role": "user" } }`.

`POST /api/owner/login` accepts `{ "accessCode": "…" }` and returns a signed owner token. `GET /api/owner/stats` returns `{ "success": true, "stats": { … } }` only for an owner token.

Habit routes return `{ "success": true, "habits": [] }`; an unauthenticated request returns HTTP 401. Invalid input returns HTTP 400, provider configuration failures return HTTP 503, and rate limits return HTTP 429. Provider credentials and `OWNER_ACCESS_CODE` belong only in the ignored `server/.env` file.

Profile requests are scoped to the user ID in the signed bearer token; clients cannot supply a target user ID. `PUT /api/profile` accepts `{ "name": "Example Member", "age": 24, "mobile": "+919876543210", "profilePicture": "data:image/png;base64,..." }`. Age may be `null`, and mobile may be an empty string. Profile pictures must be PNG, JPEG, or WebP and no larger than 512 KB. Omit `profilePicture` to leave the current picture unchanged, or pass `null` to remove it. Email is returned for display and is not editable through this endpoint; email changes need a verified email-change flow.

Successful profile responses contain the persisted public fields (`id`, `name`, `age`, `email`, `mobile`, `profilePicture`, `createdAt`, and `role`). A mobile number already assigned to another account returns HTTP 409. Profile data is stored on the existing user record in `server/data/users.json`; no separate profile record is created.

Unknown API routes and request parsing errors return JSON. OTP records, user profiles, and habits are stored in JSON files under `server/data`; production must preserve that directory on a persistent disk and use a single instance. Rate limit counters are in memory and reset when the process restarts. See [Production deployment](PRODUCTION_DEPLOYMENT.md) for backend hosting, CORS, and email-provider configuration.
