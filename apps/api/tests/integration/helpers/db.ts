import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { Client } from 'pg';
import { migrations } from '../../../migrations/index.js';

/**
 * Starts a disposable PostgreSQL 16 container, applies all migrations and
 * returns a connected client. One container per test file (Ryuk cleans it up
 * after the run); individual tests get a clean state via `truncateAll`.
 */
export interface IntegrationDb {
  client: Client;
  /** Connection parameters for building additional `pg.Pool` instances. */
  connectionParams: {
    host: string;
    port: number;
    database: string;
    user: string;
    password: string;
  };
  truncateAll(): Promise<void>;
  teardown(): Promise<void>;
}

export async function startIntegrationDb(): Promise<IntegrationDb> {
  const container: StartedPostgreSqlContainer = await new PostgreSqlContainer('postgres:16')
    .withUsername('auth_test')
    .withPassword('auth_test_password')
    .withDatabase('auth_test_db')
    .start();

  const connectionUri = container.getConnectionUri();
  const uri = new URL(connectionUri);
  const connectionParams = {
    host: uri.hostname,
    port: Number(uri.port),
    database: uri.pathname.replace(/^\//, ''),
    user: uri.username,
    password: decodeURIComponent(uri.password),
  };

  const client = new Client(connectionParams);
  await client.connect();

  for (const migration of migrations) {
    await migration.up(client);
  }

  return {
    client,
    connectionParams,
    async truncateAll(): Promise<void> {
      // Restart identity so serial-like state is clean; CASCADE covers the
      // refresh_tokens → users FK. `rooms` belongs to u2-room; the shared
      // `bookings` table is created by u4-booking and is absent until then.
      await client.query(
        'TRUNCATE rooms, refresh_tokens, audit_logs, users RESTART IDENTITY CASCADE;',
      );
    },
    async teardown(): Promise<void> {
      await client.end();
    },
  };
}
