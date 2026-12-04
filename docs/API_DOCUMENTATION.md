# API documentation

The unified Express application serves the frontend and listens for API requests under `/api` on `PORT` (3000 locally). A Render-hosted frontend uses its same-origin API; the optional GitHub Pages frontend calls the deployed Render API configured in `api-config.js`. JSON requests use `Content-Type: application/json`; protected routes require `Authorization: Bearer <token>`. User routes take their owner ID from the verified session token, not the request body.

## Endpoints

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/api/health` | Public | API and PostgreSQL readiness |
| POST | `/api/auth/register` | Public, limited | Send signup OTP (alias for send OTP) |
| POST | `/api/auth/send-otp` | Public, limited | Send signup OTP; existing frontend path |
| POST | `/api/auth/login` | Public, limited | Send OTP to an existing account |
| POST | `/api/auth/resend-otp` | Public, limited | Resend signup OTP |
| POST | `/api/auth/verify-otp` | Public, limited | Verify signup/login OTP and create persisted session |
| POST | `/api/send-otp`, `/api/resend-otp`, `/api/verify-otp` | Public, limited | Backward-compatible OTP aliases |
| GET | `/api/me` | Authenticated | Return current user or owner session details |
| GET | `/api/profile` | User | Read the signed-in user's profile |
| PUT | `/api/profile` | User | Update name, age, mobile, and profile picture |
| POST | `/api/profile/change-email` | User, limited | Send a code to a proposed new email |
| POST | `/api/profile/change-email/verify` | User, limited | Verify that code and apply the email change |
| POST | `/api/logout` | Authenticated | Revoke the current persisted session |
| POST | `/api/owner/login` | Public, limited | Exchange configured owner code for owner session |
| GET | `/api/owner/stats` | Owner | Aggregate platform metrics and masked mobile numbers |
| GET | `/api/habits` | User | Read the user's active habits with history |
| PUT | `/api/habits` | User | Compatibility snapshot update for the user's habits |
| POST | `/api/habits` | User | Create an active habit |
| PUT | `/api/habits/:id` | User | Update a habit owned by the current user |
| DELETE | `/api/habits/:id` | User | Archive a habit while retaining its logs |
| POST | `/api/habits/:id/complete` | User | Upsert a completion status for a calendar date |
| GET | `/api/habits/:id/logs` | User | Read logs, optionally filtered by `from` and `to` dates |
| GET | `/api/progress` | User | Read today's, weekly, monthly, and yearly metrics |

## Profile requests

`GET /api/profile` returns the authenticated profile fields: `id`, `name`, `age`, `email`, `emailVerified`, `mobile`, `profilePicture`, `role`, and `createdAt`/`updatedAt`. The API never accepts a target user ID for profile access.

`PUT /api/profile` accepts:

```json
{
  "name": "Example Member",
  "age": 24,
  "mobile": "+919876543210",
  "profilePicture": "data:image/png;base64,..."
}
```

Age can be `null`; mobile can be an empty string. Profile images must be PNG, JPEG, or WebP and at most 512 KB. Omit `profilePicture` to keep the current image or pass `null` to remove it. Email is read-only on this endpoint. To change email, request a code with `{ "email": "new@example.com" }` at `/api/profile/change-email`, then submit `{ "email": "new@example.com", "otp": "123456" }` to `/api/profile/change-email/verify` using the same authenticated session. A unique email or mobile conflict returns HTTP 409.

## Habits and progress

The existing frontend continues using the `GET/PUT /api/habits` snapshot endpoints. `PUT` expects `{ "habits": [...] }` and replaces that user's active habit snapshot transactionally. A habit ID owned by another user cannot be claimed. The additive individual routes can be used for operations that need separate requests. Completion dates must be valid `YYYY-MM-DD` dates; the app's calendar and aggregation use Asia/Kolkata calendar days. There is one saved completion status per habit/date.

Successful habit reads return `{ "success": true, "habits": [...] }`. Progress returns `{ "success": true, "progress": { "today": ..., "weekly": [...], "monthlyCompletions": 0, "yearlyCompletions": 0, "allTimeCompletions": 0 } }`.

## Authentication and errors

OTP challenge hashes, salts, attempt counts, and expiry are stored in PostgreSQL; raw OTPs are never persisted. A successful verification returns a signed token with a persisted session ID. Every protected call checks the database session. Logout revokes it, and expired/revoked sessions receive HTTP 401. Email change codes are bound to the authenticated user and cannot be consumed through the public login route.

Common responses: HTTP 400 for invalid input, 401 for missing/invalid authentication, 403 for forbidden access, 404 for missing owned records, 409 for identity conflicts, 410 for expired/used OTP, 429 for rate limits, and 503 for unavailable OTP provider. PostgreSQL/internal errors are returned as safe generic JSON and do not reveal SQL or connection details.

See [`DATABASE.md`](DATABASE.md) for tables/migrations and [`PRODUCTION_DEPLOYMENT.md`](PRODUCTION_DEPLOYMENT.md) for production configuration.
