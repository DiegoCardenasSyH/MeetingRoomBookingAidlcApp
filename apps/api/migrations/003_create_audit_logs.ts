import type { MigrationClient } from './index.js';

/**
 * Migration 003 — creates the `audit_logs` table (SR5.1, OB4.2).
 *
 * Auth audit events (UserLogin, TokenRefresh, TokenValidationFailure,
 * AccountLockout) are persisted here with 90-day retention managed
 * operationally (Q4). `payload` is JSONB so event shapes can evolve without
 * schema changes.
 */
export const id = '003_create_audit_logs';

export async function up(client: MigrationClient): Promise<void> {
  await client.query(`
    CREATE TABLE audit_logs (
      audit_id   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id    TEXT,
      event_type TEXT        NOT NULL,
      payload    JSONB       NOT NULL DEFAULT '{}'::jsonb,
      "timestamp" TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
}

export async function down(client: MigrationClient): Promise<void> {
  await client.query('DROP TABLE IF EXISTS audit_logs;');
}
