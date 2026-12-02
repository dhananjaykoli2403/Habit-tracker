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
| Data Store  | JSON files (`server/data/`)                                  |
| Auth        | Custom HMAC-SHA256 JWT, 6-digit cryptographic OTP            |
| SMS OTP     | Twilio Verify / Twilio SMS API                               |
| Email OTP   | Resend REST API / Nodemailer SMTP                            |
| Icons       | Font Awesome 6                                               |
| Animations  | Canvas Confetti, CSS keyframes                               |

---

## 📁 Project Structure

```
habit-tracker/
├── index.html                    # Single-page frontend application
├── profile.js                    # Authenticated profile rendering and editing
├── style.css                     # Design system & stylesheet
├── server.js                     # Root entry point (loads server/server.js)
├── package.json                  # Project metadata & dependencies
├── start_server.bat              # Windows quick-start script
├── .gitignore                    # Git ignore rules
├── CONTRIBUTING.md               # Contribution guidelines
├── README.md                     # This file
│
├── server/                       # Backend application
│   ├── server.js                 # Express app setup, CORS, routes, static serving
│   ├── .env.example              # Environment variable template
│   ├── middleware/
│   │   └── auth.js               # Token verification & role-based access control
│   ├── routes/
│   │   ├── auth.js               # Authentication endpoints (OTP, login, logout)
│   │   └── habits.js             # Habit CRUD endpoints (per-user isolated)
│   └── services/
│       ├── otpService.js         # OTP generation, delivery, verification & JWT
│       └── userService.js        # User account & habit data persistence
│
├── docs/                         # Additional documentation
│   ├── API_DOCUMENTATION.md      # API endpoint reference
│   ├── ARCHITECTURE.md           # System architecture overview
│   ├── DATABASE.md               # Data storage details
│   └── SETUP_GUIDE.md            # Detailed setup instructions
│
└── scripts/                      # Development utilities
    ├── check.js                  # Syntax validation & dependency check
    └── api-smoke.js              # API smoke tests (requires running server)
```

---

## 🚀 Getting Started

### Prerequisites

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
   cp server/.env.example server/.env
   ```

   Edit `server/.env` and set all required values (see [Environment Variables](#-environment-variables) below).

4. **Generate secure secrets:**

   ```sh
   # Generate SESSION_SECRET (at least 32 characters)
   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"

   # Generate OWNER_ACCESS_CODE (at least 20 characters)
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   ```

5. **Start the application:**

   ```sh
   npm start
   ```

6. **Open in browser:**

   Navigate to [https://habit-tracker-4wo6.onrender.com](https://habit-tracker-4wo6.onrender.com)

---

## 🔐 Environment Variables

Copy `server/.env.example` to `server/.env` before starting. **Never commit `server/.env`.**

| Variable                      | Required | Description                                            |
| ----------------------------- | -------- | ------------------------------------------------------ |
| `PORT`                        | No       | Server port (default: `3000`)                          |
| `SESSION_SECRET`              | **Yes**  | Random string, minimum 32 characters                   |
| `OWNER_ACCESS_CODE`           | **Yes**  | Owner login code, minimum 20 characters                |
| `CORS_ORIGINS`                | **Yes on Render** | Comma-separated allowed origins; include the GitHub Pages origin without its repository path |
| `TWILIO_ACCOUNT_SID`          | *        | Twilio Account SID (for SMS OTP)                       |
| `TWILIO_AUTH_TOKEN`           | *        | Twilio Auth Token                                      |
| `TWILIO_VERIFY_SERVICE_SID`   | *        | Twilio Verify Service SID                              |
| `TWILIO_PHONE_NUMBER`         | *        | Twilio phone number (for direct SMS)                   |
| `RESEND_API_KEY`              | *        | Resend API key (for email OTP)                         |
| `EMAIL_FROM`                  | No       | Sender email address                                   |
| `SMTP_HOST`                   | *        | SMTP server hostname (for email OTP via SMTP)          |
| `SMTP_PORT`                   | No       | SMTP port (default: `587`)                             |
| `SMTP_SECURE`                 | No       | Use TLS (`true`/`false`, default: `false`)             |
| `SMTP_USER`                   | *        | SMTP username                                          |
| `SMTP_PASS`                   | *        | SMTP password                                          |
| `OTP_EXPIRY_MINUTES`          | No       | OTP validity in minutes (default: `5`)                 |
| `OTP_RESEND_COOLDOWN_SECONDS` | No       | OTP resend cooldown in seconds (default: `30`)         |
| `MAX_VERIFICATION_ATTEMPTS`   | No       | Maximum OTP verification attempts (default: `3`)       |

> **\*** At least one OTP provider must be configured: Twilio (SMS) **or** Resend/SMTP (Email). The registration screen uses SMS by default, so Twilio credentials are needed for the mobile registration flow.

---

## ▶️ Running the Application

### Start the Backend Server

```sh
npm start
```

The server starts on `http://localhost:3000` and serves both the API and frontend.

### Windows Quick Start

Double-click `start_server.bat` — it checks for Node.js, installs dependencies if needed, and starts the server.

### Frontend

No separate build step is required. The frontend is a single-page HTML application served directly by Express. Open `http://localhost:3000` in your browser.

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
| POST   | `/api/send-otp`    | Public, rate limited| Send OTP via SMS or email             |
| POST   | `/api/verify-otp`  | Public, rate limited| Verify OTP and issue session token    |
| GET    | `/api/me`          | Authenticated       | Get current user profile              |
| POST   | `/api/logout`      | Authenticated       | Logout acknowledgement                |
| POST   | `/api/owner/login` | Public, rate limited| Owner login with access code          |
| GET    | `/api/owner/stats` | Owner only          | Platform analytics and user list      |
| GET    | `/api/habits`      | Authenticated       | Get habits for current user           |
| PUT    | `/api/habits`      | Authenticated       | Save habits for current user          |

For detailed request/response examples, see [`docs/API_DOCUMENTATION.md`](docs/API_DOCUMENTATION.md).

For separate GitHub Pages and Node backend setup, see [`docs/PRODUCTION_DEPLOYMENT.md`](docs/PRODUCTION_DEPLOYMENT.md).

---

## 💾 Database & Data Storage

This project uses **JSON file storage** (no external database required).

| File                           | Contents                                      |
| ------------------------------ | --------------------------------------------- |
| `server/data/users.json`       | Registered user profiles                      |
| `server/data/user_habits.json` | Per-user habit lists and completion history    |

- Files are created automatically on first use
- Gitignored — not committed to the repository
- Atomic write replacement for data safety
- Suitable for local/single-process use
- **Back up these files** before moving or resetting the server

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

Tests health endpoint, static serving, token validation, authorization, CORS, and data isolation.

### Manual Testing Checklist

- [ ] Landing page loads at `http://localhost:3000`
- [ ] User and Owner access cards are visible
- [ ] Registration form validates inputs
- [ ] OTP is sent (requires configured provider)
- [ ] OTP verification creates session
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
| `SESSION_SECRET` error on startup | Set `SESSION_SECRET` to a random value of at least 32 characters in `server/.env` |
| OTP returns HTTP 503 | Configure Twilio (SMS) or Resend/SMTP (email) credentials in `server/.env` |
| Owner login returns "not configured" | Set `OWNER_ACCESS_CODE` (minimum 20 characters) in `server/.env` |
| Port 3000 already in use | Change `PORT` in `server/.env` or stop the other process |
| `Failed to fetch` from GitHub Pages | Set `CORS_ORIGINS=https://dhananjaykoli2403.github.io` in the Render service environment, deploy the latest backend, then check `/api/health` and the CORS smoke test |
| `npm ci` fails | Ensure Node.js 18+ is installed; delete `node_modules/` and retry |
| Habits not persisting | Check `server/data/` directory exists and is writable |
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

