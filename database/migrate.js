const fs = require('fs');
const path = require('path');
const database = require('../backend/config/database');
const { getPool, closePool } = database;

async function migrate() {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [781942061]);
    await client.query(`CREATE TABLE IF NOT EXISTS database_migrations (
      migration_id TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);

    const migrationDir = path.join(__dirname, 'migrations');
    const migrationFiles = fs.readdirSync(migrationDir)
      .filter(file => /^\d+_[a-z0-9_-]+\.sql$/i.test(file))
      .sort((left, right) => {
        const leftVersion = Number(left.match(/^(\d+)_/)[1]);
        const rightVersion = Number(right.match(/^(\d+)_/)[1]);
        return leftVersion - rightVersion || left.localeCompare(right);
      });
    const versions = migrationFiles.map(file => file.match(/^(\d+)_/)[1]);
    if (new Set(versions).size !== versions.length) {
      throw new Error('Migration filenames must use a unique numeric prefix. Rename duplicate migration versions before retrying.');
    }

    for (const file of migrationFiles) {
      const applied = await client.query('SELECT 1 FROM database_migrations WHERE migration_id = $1', [file]);
      if (applied.rowCount) continue;
      const sql = fs.readFileSync(path.join(migrationDir, file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO database_migrations (migration_id) VALUES ($1)', [file]);
        await client.query('COMMIT');
        console.log(`Applied ${file}`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }

    console.log(`Database migrations complete (${migrationFiles.length} migration files).`);
  } finally {
    try { await client.query('SELECT pg_advisory_unlock($1)', [781942061]); } catch {}
    client.release();
    await closePool();
  }
}

migrate().catch(error => {
  console.error(`Database migration failed: ${database.describeConnectionError(error)}`);
  console.error(error);
  process.exitCode = 1;
});
