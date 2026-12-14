import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { startIntegrationDb, type IntegrationDb } from './helpers/db.js';

/**
 * Data-model integration tests (plan Step 4, Minimal strategy: one test per
 * data-model behavior). These run against a real PostgreSQL 16 container and
 * assert the schema produced by the migrations: clean application, the unique
 * email constraint, the refresh_tokens → users foreign key and column
 * defaults.
 */
describe('migrations — data model', () => {
  let db: IntegrationDb;

  beforeAll(async () => {
    db = await startIntegrationDb();
  });

  afterEach(async () => {
    await db.truncateAll();
  });

  afterAll(async () => {
    await db.teardown();
  });

  it('applies all migrations cleanly and creates the three tables', async () => {
    const result = await db.client.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' ORDER BY table_name;`,
    );
    const names = result.rows.map((row) => row.table_name as string);
    expect(names).toContain('users');
    expect(names).toContain('refresh_tokens');
    expect(names).toContain('audit_logs');
  });

  it('rejects a duplicate email via the unique constraint', async () => {
    await db.client.query(
      `INSERT INTO users (employee_id, email, display_name, role, password_hash)
       VALUES ('emp-1', 'alice@example.com', 'Alice', 'employee', 'hash-a');`,
    );
    await expect(
      db.client.query(
        `INSERT INTO users (employee_id, email, display_name, role, password_hash)
         VALUES ('emp-2', 'alice@example.com', 'Bob', 'employee', 'hash-b');`,
      ),
    ).rejects.toThrow(/duplicate key value/i);
  });

  it('enforces the foreign key from refresh_tokens.user_id to users.employee_id', async () => {
    await expect(
      db.client.query(
        `INSERT INTO refresh_tokens (token_hash, user_id, expires_at)
         VALUES ('hash-unknown-user', 'no-such-user', now() + interval '7 days');`,
      ),
    ).rejects.toThrow(/violates foreign key constraint/i);
  });

  it('applies the documented column defaults (role, lockout counter, consumed flag)', async () => {
    await db.client.query(
      `INSERT INTO users (employee_id, email, display_name, password_hash)
       VALUES ('emp-1', 'alice@example.com', 'Alice', 'hash-a');`,
    );
    const user = await db.client.query(
      'SELECT role, failed_login_attempts, locked_until FROM users WHERE employee_id = $1;',
      ['emp-1'],
    );
    expect(user.rows[0]).toMatchObject({
      role: 'employee',
      failed_login_attempts: 0,
      locked_until: null,
    });

    await db.client.query(
      `INSERT INTO refresh_tokens (token_hash, user_id, expires_at)
       VALUES ('hash-1', 'emp-1', now() + interval '7 days');`,
    );
    const token = await db.client.query(
      'SELECT consumed, rotated_from FROM refresh_tokens WHERE token_hash = $1;',
      ['hash-1'],
    );
    expect(token.rows[0]).toMatchObject({ consumed: false, rotated_from: null });
  });
});
