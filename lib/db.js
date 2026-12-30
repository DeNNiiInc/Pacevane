const { Pool } = require('pg');
const dbConfig = process.env.PACEVANE_LOCAL_ONLY === '1' ? null : process.env.DATABASE_URL ? { connectionString: process.env.DATABASE_URL }
  : require('node:fs').existsSync(require('node:path').join(__dirname, 'db-config.js')) ? require('./db-config') : null;

const pool = dbConfig ? new Pool({ connectionTimeoutMillis: 2500, query_timeout: 5000, ...dbConfig }) : null;
pool?.on('error', () => console.warn('Idle database connection closed'));

async function initSchema() {
  if (!pool) return;
  const client = await pool.connect();
  try {
    const query = `
      CREATE TABLE IF NOT EXISTS test_results (
        id UUID PRIMARY KEY,
        url TEXT NOT NULL,
        timestamp TIMESTAMPTZ NOT NULL,
        is_mobile BOOLEAN NOT NULL,
        scores JSONB NOT NULL,
        metrics JSONB NOT NULL,
        user_uuid TEXT NOT NULL,
        user_ip TEXT NOT NULL,
        filmstrip JSONB
      );
    `;
    await client.query(query);
    console.log("Schema initialized: test_results table ready.");
  } catch (err) {
    console.error("Error initializing schema:", err);
  } finally {
    client.release();
  }
}

module.exports = {
  pool,
  initSchema
};
