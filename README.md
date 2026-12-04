# ⚡ Habit Tracker

**Build Better Habits. Become a Better You.**

A full-stack daily habit tracking web application with real OTP authentication, streak analytics, coaching nudges, interactive charts, and an owner dashboard — built with modern JavaScript.

![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-4.x-000000?logo=express&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-CDN-06B6D4?logo=tailwindcss&logoColor=white)
![License](https://img.shields.io/badge/License-ISC-blue)

---

## 📋 Table of Contents

- [Features](#-features)
- [Technology Stack](#-technology-stack)
- [Project Structure](#-project-structure)
- [Getting Started](#-getting-started)
- [Environment Variables](#-environment-variables)
- [Running the Application](#-running-the-application)
- [API Documentation](#-api-documentation)
- [Database & Data Storage](#-database--data-storage)
- [Testing & Checks](#-testing--checks)
- [Troubleshooting](#-troubleshooting)
- [Contributing](#-contributing)
- [License](#-license)

---

## ✨ Features

### User Features
- **Landing Page** — Premium, animated landing page with app-like opening experience
- **OTP Authentication** — Real SMS (Twilio) or Email (Resend/SMTP) OTP verification
- **User Dashboard** — Personal dashboard with habit tracking, streaks, and progress
- **View & Edit Profile** — Authenticated profile card with editable name, age, mobile number, and profile picture
- **Daily Habit Tracking** — Add, edit, complete, and delete habits by date
- **Streak Analytics** — Track daily, weekly, monthly, and yearly completion streaks
- **Interactive Charts** — Visual progress charts powered by Chart.js
- **Coaching Nudges** — Motivational nudges based on local rule engine (no external AI)
- **Calendar View** — Date-based habit completion with Asia/Kolkata timezone
- **Category Management** — Organize habits by category (Health, Learning, Mindfulness, etc.)
- **Dark/Light Theme** — Toggle between dark and light UI themes
- **Responsive Design** — Mobile-first design that works across all screen sizes
- **Local Cache** — Browser sessionStorage cache with server sync for offline resilience

### Owner Features
- **Owner Dashboard** — Platform-wide analytics and user management
- **Access Code Authentication** — Secure owner login via server-configured access code
- **User Statistics** — Total users, active today, habits count, and consistency metrics
- **Completion Analytics** — Weekly, monthly, and yearly completion tracking

### Security
- **Cryptographic OTP** — Server-side 6-digit OTP with HMAC-SHA256 hashing
- **Rate Limiting** — Per-IP rate limiting on OTP send, verify, and owner login
- **Signed Session Tokens** — Custom HMAC-SHA256 JWT tokens with 30-day expiry
- **Timing-Safe Comparisons** — Constant-time comparison for tokens and access codes
- **CORS Protection** — Configurable origin allowlist
- **No Exposed Secrets** — `.env` files are gitignored; `.env.example` has placeholders only

---

## 🛠 Technology Stack

| Layer       | Technology                                                   |
| ----------- | ------------------------------------------------------------ |
| Frontend    | HTML5, CSS3, JavaScript (ES6+), Tailwind CSS (CDN), Chart.js |
| Backend     | Node.js 18+, Express 4.x                                    |
| Data Store  | PostgreSQL (`pg`, versioned SQL migrations)                   |
| Auth        | Custom HMAC-SHA256 JWT, 6-digit cryptographic OTP            |
| SMS OTP     | Twilio Verify / Twilio SMS API                               |
| Email OTP   | Resend REST API / Nodemailer SMTP                            |
| Icons       | Font Awesome 6                                               |
| Animations  | Canvas Confetti, CSS keyframes                               |

---

## 📁 Project Structure

```
Habit-Tracker/
  frontend/                         # Static assets served by Express; also usable on GitHub Pages
    index.html
    style.css
    api-config.js
    profile.js
  backend/                          # Express server, API, and private runtime data
    config/database.js
    controllers/                    # Auth, user, and habit controllers
    middleware/
    models/                         # PostgreSQL persistence models
    routes/                         # REST route definitions
    services/                       # OTP, email, and service facades
    data/                           # Ignored legacy JSON data for import
    utils/
    server.js
    package.json                    # Backend dependencies; start from repository root
    .env.example
  database/                         # SQL migrations and import scripts
  scripts/                          # Checks and API smoke test
  docs/
  package.json                      # Root npm workspace commands
  package-lock.json
  index.html                        # GitHub Pages redirect to frontend/
  docker-compose.yml                # Local PostgreSQL
```

---

## 🚀 Getting Started

### Prerequisites

- **PostgreSQL 14+** or Docker Desktop for the included local PostgreSQL service

- **Node.js** 18 or newer — [Download](https://nodejs.org)
- **npm** (included with Node.js)
- **Twilio Account** — Required for SMS OTP ([sign up](https://www.twilio.com/try-twilio))
- **Resend Account** or **SMTP Server** — Optional, for email OTP ([sign up](https://resend.com))

### Installation

1. **Clone the repository:**

   ```sh
   git clone https://github.com/dhananjaykoli2403/Habit-tracker.git
   cd Habit-tracker
   ```

2. **Install dependencies:**

   ```sh
   npm ci
   ```

3. **Configure environment variables:**

   ```sh
   cp backend/.env.example backend/.env
   ```

   Edit `backend/.env` and set all required values (see [Environment Variables](#-environment-variables) below).

   The backend loads this file by its absolute path (`backend/.env`) before importing routes or database code. Keep local development credentials in this file and production credentials in the deployment environment; never commit the local file. A `DATABASE_URL` already set in the process environment takes precedence over `backend/.env`, so check that source if startup diagnostics report `process environment`.

4. **Start local PostgreSQL (Docker option):**

   ```sh
   docker compose up -d postgres
   ```

   The local database is bound to `127.0.0.1:5432`. Set `DATABASE_URL` in `backend/.env` to match the database name and user in `docker-compose.yml`; the example file leaves it blank so no database credentials are implied. If using another PostgreSQL instance, use the URL supplied by that provider.

   For the existing Supabase database, open the project dashboard's **Connect** dialog and copy its connection string. A persistent Node backend should use the direct connection when its network supports IPv6; for IPv4-only networks, choose the Supabase **Session pooler** string. Use the host, port, username, database, and password shown there without guessing. For the pooler, preserve its username exactly as shown (it commonly has the form `postgres.<project-ref>`). Paste the complete string into `DATABASE_URL` in `backend/.env`; percent-encode reserved password characters. Download the project's root certificate from Database Settings and set `PGSSL_CA_CERT` to its path; keep `PGSSLMODE=verify-full` and `PGSSL_REJECT_UNAUTHORIZED=true`. See [Supabase connection options and SSL setup](https://supabase.com/docs/guides/database/connecting-to-postgres).

5. **Generate secure secrets:**

   ```sh
   # Generate SESSION_SECRET (at least 32 characters)
   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"

   # Generate OWNER_ACCESS_CODE (at least 20 characters)
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   ```

6. **Create the schema and starter templates:**

   ```sh
   npm run db:check
   npm run db:migrate
   ```

   `npm run db:check` runs a `SELECT 1` connection check and reports DNS, authentication, timeout, and server availability errors with their original PostgreSQL details. Database credentials containing reserved URL characters must percent-encode those characters.

   To import legacy data from `backend/data/` without changing those JSON files, first review a dry run and then import:

   ```sh
   npm run db:import-json:dry-run
   npm run db:import-json
   ```

   The importer is transactional and idempotent. It keeps existing database records, skips conflicting identities for review, and does not import old browser sessions.

7. **Start the application:**

   ```sh
   npm start
   ```

8. **Open in browser:**

   Navigate to [https://habit-tracker-4wo6.onrender.com](https://habit-tracker-4wo6.onrender.com)

---

## 🔐 Environment Variables

Copy `backend/.env.example` to `backend/.env` before starting. **Never commit `backend/.env`.**

| Variable                      | Required | Description                                            |
| ----------------------------- | -------- | ------------------------------------------------------ |
| `PORT`                        | No       | Server port (default: `3000`)                          |
| `DATABASE_URL`                | **Yes**  | PostgreSQL connection URL                               |
| `NODE_ENV`                    | No       | `development` locally; `production` enables proxy trust and production security headers |
| `PGSSLMODE`                   | No       | Blank, `require`, or `verify-full`; certificate verification cannot be disabled |
| `PGSSL_REJECT_UNAUTHORIZED`   | No       | Must remain `true`; configure the provider CA with `PGSSL_CA_CERT` when needed |
| `PGSSL_CA_CERT`               | No       | Path to the provider's trusted PostgreSQL root CA certificate |
| `DB_POOL_MAX`                 | No       | Maximum pooled PostgreSQL connections (default: `10`)  |
| `SESSION_SECRET`              | **Yes**  | Random string, minimum 32 characters                   |
| `OWNER_ACCESS_CODE`           | **Yes**  | Owner login code, minimum 20 characters                |
| `CORS_ORIGINS`                | **When using GitHub Pages** | Comma-separated allowed origins; include the GitHub Pages origin without its repository path |
| `TWILIO_ACCOUNT_SID`          | *        | Twilio Account SID (for SMS OTP)                       |
| `TWILIO_AUTH_TOKEN`           | *        | Twilio Auth Token                                      |
| `TWILIO_VERIFY_SERVICE_SID`   | *        | Twilio Verify Service SID                              |
| `TWILIO_PHONE_NUMBER`         | *        | Twilio phone number (for direct SMS)                   |
| `RESEND_API_KEY`              | *        | Resend API key (for email OTP)                         |
| `EMAIL_FROM`                  | No       | Verified sender address for Resend                     |
| `SMTP_HOST`                   | *        | Gmail SMTP host: `smtp.gmail.com`                      |
| `SMTP_PORT`                   | No       | Gmail SMTP port: `465`                                 |
| `SMTP_SECURE`                 | No       | Gmail implicit TLS: `true`                             |
| `SMTP_USER`                   | *        | Gmail account that generated the Google App Password   |
| `SMTP_PASS`                   | *        | Google App Password (not the normal Gmail password)    |
| `SMTP_FROM`                   | No       | Optional sender display name; address must match `SMTP_USER` |
| `OTP_EXPIRY_MINUTES`          | No       | OTP validity in minutes (default: `5`)                 |
| `OTP_RESEND_COOLDOWN_SECONDS` | No       | OTP resend cooldown in seconds (default: `30`)         |
| `MAX_VERIFICATION_ATTEMPTS`   | No       | Maximum OTP verification attempts (default: `5`)       |
| `BCRYPT_ROUNDS`               | No       | Password hash cost from 10 to 14 (default: `12`)       |

> **\*** Configure Resend or SMTP for email OTP registration and password recovery. Twilio is only needed for the legacy mobile OTP API.

For Gmail SMTP, enable 2-Step Verification and create a Google App Password. Put the Gmail account that created the App Password in `SMTP_USER` and the App Password in `SMTP_PASS`; `SMTP_FROM` must use the same address. `EMAIL_FROM` is only used by Resend. Run `npm run email:check` to verify SMTP authentication without sending an email. Run `npm run email:check -- --send-test` to send a test message to `SMTP_USER`, or add a recipient address after `--send-test`. The diagnostic prints configuration state and safe error details without displaying credentials or OTPs.

For Gmail on Render, add `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_SECURE=true`, `SMTP_USER`, `SMTP_PASS`, and an `SMTP_FROM` address matching `SMTP_USER` in the web service's private environment settings. Never put provider credentials in frontend files or `render.yaml`.

Password signup, login, password recovery, and password changes use the email address as the verified identity. Existing OTP-only accounts keep their records and can set their first password after email verification.

---

## ▶️ Running the Application

### Start the Unified Express Application

```sh
npm start
```

Run this once from the repository root. After PostgreSQL is running and migrations have been applied, one Express process serves the frontend at `http://localhost:3000` and the API under `http://localhost:3000/api`.

### Windows Quick Start

This invokes repository-root `npm start`; start only one server process.

Double-click `start_server.bat` — it checks for Node.js, installs dependencies if needed, and starts the server.

### Frontend

No separate frontend server or build step is required for local development. Express serves the single-page app and its assets. Open `http://localhost:3000` in your browser; opening the app through Live Server or Vite on another port is not supported in the unified local setup.

### Development

```sh
npm run dev
```

> Note: Hot-reload is not configured. Restart the server manually after backend changes. Frontend changes take effect on page refresh.

---

## 📡 API Documentation

All endpoints are served from the same origin. Protected routes require `Authorization: Bearer <token>`.

| Method | Path               | Access              | Description                           |
| ------ | ------------------ | ------------------- | ------------------------------------- |
| GET    | `/api/health`      | Public              | Health check                          |
| POST   | `/api/auth/register` | Public, rate limited | Start password signup and send email OTP |
| POST   | `/api/auth/login`  | Public, rate limited | Sign in with email and password; requests without a password retain legacy OTP behavior |
| POST   | `/api/auth/forgot-password` | Public, rate limited | Send password reset code |
| POST   | `/api/auth/reset-password` | Public, rate limited | Verify reset code and save a new password |
| POST   | `/api/auth/change-password` | Authenticated, rate limited | Change password and revoke other sessions |
| GET    | `/api/auth/me`     | Authenticated       | Validate session and return current user |
| POST   | `/api/send-otp`    | Public, rate limited| Send OTP via SMS or email             |
| POST   | `/api/verify-otp`  | Public, rate limited| Verify OTP and issue session token    |
| GET    | `/api/me`          | Authenticated       | Get current user profile              |
| GET    | `/api/profile`     | Authenticated       | Read the signed-in user's profile     |
| PUT    | `/api/profile`     | Authenticated       | Update name, age, mobile, and picture |
| POST   | `/api/profile/change-email` | Authenticated | Send email change verification code |
| POST   | `/api/profile/change-email/verify` | Authenticated | Verify and apply email change |
| POST   | `/api/logout`      | Authenticated       | Logout acknowledgement                |
| POST   | `/api/owner/login` | Public, rate limited| Owner login with access code          |
| GET    | `/api/owner/stats` | Owner only          | Platform analytics and user list      |
| GET    | `/api/habits`      | Authenticated       | Get habits for current user           |
| PUT    | `/api/habits`      | Authenticated       | Save habits for current user          |
| GET    | `/api/progress`    | Authenticated       | Read current user's progress summary  |

For detailed request/response examples, see [`docs/API_DOCUMENTATION.md`](docs/API_DOCUMENTATION.md).

The same Render web service can serve both the frontend and API. GitHub Pages remains an optional static frontend; when used, it calls the Render API. See [`docs/PRODUCTION_DEPLOYMENT.md`](docs/PRODUCTION_DEPLOYMENT.md).

---

## 💾 Database & Data Storage

The backend uses **PostgreSQL** for accounts, profiles, habits, daily completion logs, OTP challenge hashes, session revocation, and shared rate limits. SQL migrations are in `database/migrations/`; `database_migrations` records applied migrations. Local development can use Docker Compose or any PostgreSQL 14+ server.

| File                           | Contents                                      |
| ------------------------------ | --------------------------------------------- |
| `users` + `user_profiles`      | Account, optional password hash, and profile picture per user |
| `habits`                       | Owner-scoped habit definitions and archive state |
| `habit_logs`                   | One unique completion status per habit and calendar date |
| `otp_challenges`               | Hashed, expiring OTP challenges and pending verification context |
| `user_sessions`                | Persisted session IDs, expiry, and logout revocation |
| `rate_limit_buckets`           | Shared rate limit counters across server instances |

- Database ownership is enforced through user IDs, foreign keys, composite owner keys, and owner-scoped API queries.
- Legacy JSON files are not deleted or overwritten; review `npm run db:import-json:dry-run` before running the importer.
- Legacy email verification state is imported as unverified because the old records do not prove which address was verified.
- See [`docs/DATABASE.md`](docs/DATABASE.md), [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), and [`docs/PRODUCTION_DEPLOYMENT.md`](docs/PRODUCTION_DEPLOYMENT.md) for details.

For more details, see [`docs/DATABASE.md`](docs/DATABASE.md).

---

## ✅ Testing & Checks

### Syntax & Dependency Check

```sh
npm run check
```

Validates inline scripts, backend syntax, local asset references, and runtime dependencies.

### API Smoke Tests

Start the server first, then in a separate terminal:

```sh
npm run smoke
```

Tests health endpoint, static serving, unauthenticated access controls, CORS, and API error behavior. It does not create real accounts or complete OTP delivery; those checks require a configured database and OTP provider.

### Manual Testing Checklist

- [ ] Landing page loads at `http://localhost:3000`
- [ ] User and Owner access cards are visible
- [ ] Registration form validates inputs
- [ ] OTP is sent (requires configured provider)
- [ ] OTP verification creates session
- [ ] View Profile shows the authenticated user's saved fields
- [ ] Edit name, age, mobile, and picture; reload and verify they persist
- [ ] Change email only after verifying the new address
- [ ] User dashboard shows habits
- [ ] Habits can be added, completed, and deleted
- [ ] Streak and chart analytics update correctly
- [ ] Owner login works with access code
- [ ] Owner dashboard shows user statistics
- [ ] Dark/light theme toggle works
- [ ] Logout clears session

---

## 🔧 Troubleshooting

| Problem | Solution |
| ------- | -------- |
| `SESSION_SECRET` error on startup | Set `SESSION_SECRET` to a random value of at least 32 characters in `backend/.env` |
| OTP returns HTTP 503 | Configure Twilio (SMS) or Resend/SMTP (email) credentials in `backend/.env` |
| Owner login returns "not configured" | Set `OWNER_ACCESS_CODE` (minimum 20 characters) in `backend/.env` |
| Port 3000 already in use | Stop the other server process; start the app once with the repository-root command |
| `Failed to fetch` from GitHub Pages | Set `CORS_ORIGINS=https://dhananjaykoli2403.github.io` in the Render service environment, deploy the latest backend, then check `/api/health` and the CORS smoke test |
| `npm ci` fails | Ensure Node.js 18+ is installed; delete `node_modules/` and retry |
| `DATABASE_URL` is missing or PostgreSQL is unavailable | Start PostgreSQL, set the URL in `backend/.env`, and run `npm run db:migrate` |
| Supabase returns PostgreSQL `28P01` authentication failure | Copy the current Session Pooler URL from Supabase, preserve its exact `postgres.<project-ref>` username, encode reserved password characters, and check that a `DATABASE_URL` process variable is not overriding `backend/.env` |
| Schema missing | Run `npm run db:migrate` against the intended database |
| Existing JSON accounts are missing | Run `npm run db:import-json:dry-run`, inspect counts/conflicts, then `npm run db:import-json` |
| Session expired | Tokens expire after 30 days; log in again |

---

## 🤝 Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md) for the local development workflow.

---

## 📄 License

This project is licensed under the [ISC License](https://opensource.org/licenses/ISC).

---

<div align="center">

**Habit Tracker** — Build Better Habits. Become a Better You. ⚡

</div>

