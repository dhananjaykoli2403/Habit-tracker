# API documentation

The server listens on `PORT` (3000 by default) and serves the frontend and JSON API from the same origin.

All JSON request bodies use `Content-Type: application/json`. Protected routes require `Authorization: Bearer <token>`.

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/api/health` | Public | Health check |
| POST | `/api/send-otp` | Public, rate limited | Send a real OTP by SMS or email |
| POST | `/api/verify-otp` | Public, rate limited | Verify OTP and issue a signed user token |
| GET | `/api/me` | User or owner | Return the current token profile |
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

OTP records and rate limits are held in process memory. Restarting the server clears pending OTPs and rate-limit windows. The JSON data files persist user and habit records on disk; this storage is suitable for local use, not multi-instance production hosting.
