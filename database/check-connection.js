const database = require('../backend/config/database');

async function checkConnection() {
  try {
    const connected = await database.verifyConnection();
    if (!connected) throw new Error('PostgreSQL returned an unexpected result for SELECT 1.');
    console.log('PostgreSQL connection successful (SELECT 1).');
  } catch (error) {
    console.error(`PostgreSQL connection check failed: ${database.describeConnectionError(error)}`);
    console.error(error);
    process.exitCode = 1;
  } finally {
    await database.closePool().catch(error => {
      console.error(`Failed to close the PostgreSQL pool: ${database.describeConnectionError(error)}`);
      process.exitCode = 1;
    });
  }
}

checkConnection();
