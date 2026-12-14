import pg from 'pg';
import type { Config } from '../../config/index.js';
import type { Logger } from 'pino';

/**
 * Creates the PostgreSQL connection pool (CD1.2: `pg.Pool`, size from config).
 * Pool errors are logged, never swallowed — a dead pool must be observable
 * (Construction guardrails: errors surfaced or logged).
 */
export function createPool(config: Config, logger: Logger): pg.Pool {
  const pool = new pg.Pool({
    connectionString: config.DATABASE_URL,
    max: config.DB_POOL_SIZE,
    ssl: config.DB_SSL ? { rejectUnauthorized: false } : undefined,
  });

  pool.on('error', (error) => {
    logger.error({ err: error }, 'Unexpected PostgreSQL pool error');
  });

  return pool;
}
