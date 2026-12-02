# Data storage

This project uses JSON files rather than a database server.

- `server/data/users.json` contains registered user records. Profile edits update the existing record by its authenticated `id`; the added `profilePicture` field is optional and existing records work without a migration. Name, age, mobile, and picture edits update `updatedAt`; `createdAt` remains the account creation date. Profile pictures are stored as validated PNG/JPEG/WebP data URLs (maximum 512 KB) on that user record.
- `server/data/user_habits.json` maps each user ID to that user's habit list and completion history.

The files are created the first time the user service runs and are ignored by Git. Keep backups outside the repository. Do not delete them to reset the application unless you intentionally want to erase local account data.

The service uses atomic file replacement for individual writes, but it does not implement database transactions, migrations, cross process locking, or replication. Run one server process and keep this store on a local filesystem. A relational database and migration layer would be needed before multi-instance hosting.
