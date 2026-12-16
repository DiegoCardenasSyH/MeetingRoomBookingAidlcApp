import { expect } from 'vitest';
import pg from 'pg';
import { migrations } from '../../migrations/index.js';

/**
 * Shared test helpers for the u5-audit unit tests (unit-test-instructions.md,
 * "Test Data Management" and "Mocking / Stubbing Guidance").
 *
 * Database tests run against a real PostgreSQL 16 instance (the compose
 * service from the infrastructure specification): the connection comes from
 * the `DATABASE_URL` environment variable — no credential in code. The audit
 * schema is brought up by applying the monolith's migrations on connect.
 *
 * Rows are seeded inside transactions that are always rolled back — tests
 * never commit — matching the append-only, indefinite-retention production
 * posture (BR1.8) with no test-data cleanup job.
 */

/** Fixed identifiers so AND-combination behaviour (BR2.2) is distinguishable from OR. */
export const IDS = {
  userA: '11111111-1111-4111-8111-111111111111',
  userB: '22222222-2222-4222-8222-222222222222',
  adminUser: '33333333-3333-4333-8333-333333333333',
  room1: '44444444-4444-4444-8444-444444444444',
  room2: '55555555-5555-4555-8555-555555555555',
  key1: '66666666-6666-4666-8666-666666666666',
  key2: '77777777-7777-4777-8777-777777777777',
} as const;

/** Parses an ISO-8601 UTC instant into a Date (UTC timestamps everywhere). */
export function utc(iso: string): Date {
  return new Date(iso);
}

/**
 * Connects to the real test PostgreSQL instance and applies every migration,
 * mirroring what the deploy-time migration runner does. Fails loudly when
 * `DATABASE_URL` is not set — the tests must never fall back to a stub.
 */
export async function connectTestDb(): Promise<pg.Client> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error(
      'DATABASE_URL is not set — start the test PostgreSQL instance and export DATABASE_URL ' +
        '(unit-test-instructions.md: database tests run against a real PostgreSQL instance)',
    );
  }

  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();

  // Apply pending migrations once, tracked like the monolith's migrate runner
  // (src/db/migrate.ts) so repeated test files do not re-apply applied ids.
  // The advisory lock serializes concurrent test files racing the same fresh
  // database: parallel `CREATE TABLE` statements collide on the pg_type
  // catalog ("duplicate key value violates unique constraint
  // pg_type_typname_nsp_index").
  const advisoryKey = 721834921;
  await client.query('SELECT pg_advisory_lock($1)', [advisoryKey]);
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id        TEXT        PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);
    for (const migration of migrations) {
      const applied = await client.query('SELECT 1 FROM schema_migrations WHERE id = $1', [
        migration.id,
      ]);
      if (applied.rowCount && applied.rowCount > 0) {
        continue;
      }
      await client.query('BEGIN');
      try {
        await migration.up(client);
        await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [migration.id]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [advisoryKey]);
  }
  return client;
}

/** Builds a `pg.Pool` over the same `DATABASE_URL` (for the route-layer tests). */
export function createTestPool(): pg.Pool {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is not set (unit-test-instructions.md database prerequisite)');
  }
  return new pg.Pool({ connectionString: databaseUrl, max: 2 });
}

/**
 * Runs `fn` inside a transaction that is always rolled back. Rejections
 * raised inside `fn` (e.g. expected CHECK violations) abort the transaction,
 * so each expected-failure case opens its own savepointed scope via
 * {@link withSavepoint}.
 */
export async function withRollback<T>(
  client: pg.Client | pg.PoolClient,
  fn: () => Promise<T>,
): Promise<T> {
  await client.query('BEGIN');
  try {
    return await fn();
  } finally {
    await client.query('ROLLBACK');
  }
}

/**
 * Runs `fn` inside a savepoint: an expected statement failure aborts only the
 * savepoint, so the surrounding transaction stays usable for further cases.
 */
export async function withSavepoint<T>(
  client: pg.Client | pg.PoolClient,
  name: string,
  fn: () => Promise<T>,
): Promise<T> {
  await client.query(`SAVEPOINT ${name}`);
  try {
    return await fn();
  } finally {
    await client.query(`ROLLBACK TO ${name}`);
  }
}

/** Asserts that a rejected promise is a PostgreSQL check-constraint violation (SQLSTATE 23514). */
export async function expectCheckViolation(run: () => Promise<unknown>): Promise<void> {
  await expect(run()).rejects.toMatchObject({ code: '23514' });
}
