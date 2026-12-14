import type { MigrationClient } from './index.js';

/**
 * Migration 001 — creates the `users` table (FR1.2, FR1.3, BR1.4, SR4.1).
 *
 * - `employee_id` is the primary key: login by employee ID (FR1.2).
 * - `email` is unique: login by email (UC1 step 2).
 * - `role` is `employee` or `admin` (UC2).
 * - `password_hash` stores a bcrypt hash, never plaintext (BR1.4).
 * - `failed_login_attempts` / `locked_until` implement account lockout
 *   (SR4.1 / Q6), shared across replicas via the database (SD2.2).
 */
export const id = '001_create_users';

export async function up(client: MigrationClient): Promise<void> {
  await client.query(`
    CREATE TABLE users (
      employee_id           TEXT           PRIMARY KEY,
      email                 TEXT           NOT NULL UNIQUE,
      display_name          TEXT           NOT NULL,
      role                  TEXT           NOT NULL DEFAULT 'employee'
                            CHECK (role IN ('employee', 'admin')),
      password_hash         TEXT           NOT NULL,
      failed_login_attempts INTEGER        NOT NULL DEFAULT 0,
      locked_until          TIMESTAMPTZ,
      created_at            TIMESTAMPTZ    NOT NULL DEFAULT now()
    );
  `);
}

export async function down(client: MigrationClient): Promise<void> {
  await client.query('DROP TABLE IF EXISTS users;');
}
