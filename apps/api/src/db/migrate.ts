import { createLogger } from '../adapters/observability/logger.js';
import { loadConfig } from '../config/index.js';
import { createPool } from '../adapters/db/pool.js';
import { migrations } from '../../migrations/index.js';

/**
 * Migration runner: applies pending migrations in order, tracking applied ids
 * in a `schema_migrations` table. Idempotent — running twice is a no-op.
 * Executed by `npm run migrate` (compiled output) at deploy time.
 */
async function main(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger(config);
  const pool = createPool(config, logger);

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id        TEXT        PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);

    for (const migration of migrations) {
      const applied = await pool.query('SELECT 1 FROM schema_migrations WHERE id = $1', [
        migration.id,
      ]);
      if (applied.rowCount && applied.rowCount > 0) {
        logger.info({ migration: migration.id }, 'Migration already applied, skipping');
        continue;
      }

      logger.info({ migration: migration.id }, 'Applying migration');
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await migration.up(client);
        await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [migration.id]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    }

    logger.info('All migrations applied');
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  // Fail loud: a partially applied migration must abort the deploy.
  console.error(error);
  process.exit(1);
});
