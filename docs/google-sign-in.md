# Enable Google Sign-In

Google Sign-In uses Google Identity Services in the browser and verifies the returned ID token on the backend. No Google client secret is used or needed for this flow.

## Google Cloud setup

1. In Google Cloud Console, select or create a project and configure the OAuth consent screen (branding, audience, and required contact details).
2. Create an OAuth client ID with application type **Web application**.
3. Add these authorized JavaScript origins for the app environments you use:
   - `http://localhost:3000`
   - `https://habit-tracker-4wo6.onrender.com`
   - `https://dhananjaykoli2403.github.io`
4. Save the OAuth client ID. GIS uses popup mode, so no redirect URI is required.

## Backend setup

1. Set `GOOGLE_CLIENT_ID` to that client ID in `backend/.env` for local development and in the backend host's environment settings for deployment. The client ID is public configuration; do not add a client secret.
2. Apply the schema migration with `npm run db:migrate` before deploying the backend. Migration `004_google_auth.sql` adds the unique Google subject column to `users`.
3. Deploy the backend and frontend. The backend exposes the public client ID from `/api/auth/google/config`; token verification, account linking, and session creation remain server-side.

For an OAuth consent screen in testing mode, add the Google accounts that will test the flow as test users. Publish the consent screen if the app should accept general users, subject to Google's review requirements for the scopes and audience you configure.
