# PostgreSQL data model

The application uses PostgreSQL through the `pg` connection pool. SQL migrations are ordered files in `database/migrations/`; `database_migrations` records which files completed. `npm run db:migrate` takes a PostgreSQL advisory lock and runs each pending migration in its own transaction. The API refuses to start until PostgreSQL is reachable and the schema has been migrated.

## Tables and ownership

```mermaid
erDiagram
  users ||--|| user_profiles : has
  users ||--o{ habits : owns
  users ||--o{ habit_logs : owns
  habits ||--o{ habit_logs : records
  users ||--o{ user_sessions : opens
  users {
    text id PK
    varchar full_name
    text email
    boolean email_verified
    varchar mobile_number
    smallint age
    text role
    timestamptz created_at
  }
  user_profiles {
    text user_id PK,FK
    text profile_picture_url
  }
  habits {
    text id PK
    text user_id FK
    varchar habit_name
    date start_date
    text status
    jsonb extra_data
  }
  habit_logs {
    bigint id PK
    text user_id FK
    text habit_id FK
    date completion_date
    text completion_status
  }
  user_sessions {
    uuid session_id PK
    text user_id FK
    timestamptz expires_at
    timestamptz revoked_at
  }
```

`users` is the account identity and existing profile record. `user_profiles` stores the optional avatar separately without creating duplicate user identities. The composite foreign key `(habit_id, user_id)` on `habit_logs` prevents a log from referencing another user's habit; `(habit_id, completion_date)` is unique. API queries always use the signed-in user's ID, and update/delete statements include both the row ID and owner ID. Email and mobile have case-normalized/unique indexes. Habits retain their logs when archived.

`habit_templates` stores idempotently seeded starter habits. `otp_challenges` stores only an HMAC hash and salt, expiry, attempt count, and the minimum temporary delivery context; raw codes are never stored. `otp_cooldowns` and `rate_limit_buckets` coordinate limits across instances. `user_sessions` stores revocation and expiry for signed tokens, enabling logout invalidation.

Profile pictures continue to accept validated PNG, JPEG, and WebP data URLs up to 512 KB so the current frontend upload flow remains compatible. These values are stored in `user_profiles.profile_picture_url` as text. A future object-storage migration can replace that column with an object URL without changing profile API ownership rules.

## Migrate and seed

Configure `DATABASE_URL`, then run:

```sh
npm run db:migrate
```

Migration `001_initial_schema.sql` creates tables, constraints, and indexes. Migration `002_seed_habit_templates.sql` inserts the built-in starter templates using an idempotent upsert. To inspect the SQL manually, `database/schema.sql` is a psql convenience file; use the migration runner in normal operation so the ledger and advisory lock remain accurate.

## Import existing JSON records

The legacy source files under ignored `backend/data/` remain untouched. Run a dry run first:

```sh
npm run db:import-json:dry-run
npm run db:import-json
```

The importer reads `users.json`, `user_habits.json`, and `otp_records.json`, then performs a single PostgreSQL transaction. It preserves source user IDs, profile values, habit IDs and dates, and unexpired hashed OTPs. It is idempotent for records already present. If a source email or mobile is assigned to another PostgreSQL user ID, that account is skipped and counted for manual review rather than merged. Existing PostgreSQL data is not overwritten. OTP challenges are imported only while unexpired, and old sessions are not imported; users need to verify a fresh OTP after cutover. Legacy email verification is imported as `false`, because the old records do not reliably show whether the email itself was verified.

Back up both the source JSON and PostgreSQL before a production import. Review dry-run counts and resolve identity conflicts before switching traffic. Re-running the importer after a partial/manual reconciliation is safe.

## Backups and operations

Use the database host's scheduled backup and point-in-time recovery features for production. Do not commit `DATABASE_URL`, database credentials, OTP provider keys, `SESSION_SECRET`, or owner secrets. The local Compose service binds only to loopback and uses trust authentication for development convenience; never reuse that configuration for a network-accessible database.
