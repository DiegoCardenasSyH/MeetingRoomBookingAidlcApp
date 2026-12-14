import type { MigrationClient } from './index.js';

/**
 * Migration 002 — creates the `refresh_tokens` table (BR1.3, BR1.4, SR1.1).
 *
 * - `token_hash` is the primary key: bcrypt hash of the refresh token JWT
 *   (BR1.4); the plaintext token is never stored.
 * - `user_id` references `users.employee_id` and cascades on delete
 *   (UC1 step 7; entities.md: "cascade delete when user is removed").
 * - `expires_at` enforces the 7-day TTL (SR1.1).
 * - `consumed` marks rotation: a consumed token can no longer be used (BR1.3).
 * - `rotated_from` records the previous token hash in the rotation chain
 *   (BR1.3).
 */
export const id = '002_create_refresh_tokens';

export async function up(client: MigrationClient): Promise<void> {
  await client.query(`
    CREATE TABLE refresh_tokens (
      token_hash    TEXT        PRIMARY KEY,
      user_id       TEXT        NOT NULL REFERENCES users (employee_id) ON DELETE CASCADE,
      expires_at    TIMESTAMPTZ NOT NULL,
      consumed      BOOLEAN     NOT NULL DEFAULT false,
      rotated_from  TEXT,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
}

export async function down(client: MigrationClient): Promise<void> {
  await client.query('DROP TABLE IF EXISTS refresh_tokens;');
}
