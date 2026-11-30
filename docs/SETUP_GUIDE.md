# Setup guide

## Requirements

- Node.js 18 or newer
- npm
- A Twilio Verify/SMS account to use the current mobile registration flow
- Optional Resend or SMTP settings for email based API requests

## Install and configure

From the repository root:

```sh
npm ci
```

Copy `server/.env.example` to `server/.env`. Generate a random `SESSION_SECRET` with at least 32 characters and an `OWNER_ACCESS_CODE` with at least 20 characters. Put Twilio account credentials and a Verify service SID in that local file. Never use the example placeholders as production secrets.

To generate a secret in Node.js, run:

```sh
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

Start the app with `npm start`, then visit `http://localhost:3000`. Stop it with Ctrl+C. The `npm run dev` command starts the same server; automatic reload is not configured.

If the provider is not configured, the OTP endpoint returns HTTP 503. SMS and email delivery require valid provider credentials and access to the provider network.

## GitHub Pages production setup

GitHub Pages hosts the static frontend but not this Node.js backend. The production API URL is set in `api-config.js`; the standard Pages origin is allowlisted by the backend, while custom domains can be added through `CORS_ORIGINS`. Configure production email-provider variables on the backend host. See [Production deployment](PRODUCTION_DEPLOYMENT.md) for step-by-step instructions. Local development continues to use port 3000.

## Runtime files

The backend creates `server/data/users.json` and `server/data/user_habits.json` when it first needs them. Back up these files before replacing or moving the workspace.
