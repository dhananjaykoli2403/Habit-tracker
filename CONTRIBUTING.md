# Contributing

1. Create a branch for each change.
2. Install dependencies with `npm ci` and configure local settings using `backend/.env.example`.
3. Run `npm run check` and manually check any affected screens or API routes.
4. Keep credentials, local data, logs, and generated dependency folders out of commits.
5. Describe user-visible changes and the checks you ran in the pull request.

Preserve the existing UI and Asia/Kolkata date rules unless a change explicitly updates them. Do not use test OTPs or bypass authentication in committed code.
