import type { MigrationClient } from './index.js';

/**
 * Migration 007 — aligns the user identity columns with AuthUnit's identity
 * model (fixes `22P02 invalid input syntax for type uuid: "emp-001"`).
 *
 * The identity that flows through the system is the `users.employee_id` TEXT
 * primary key (migration 001): the JWT `sub` claim, the Contract 1
 * `AuthResult.userId` and the seeded demo users (`emp-001`, `admin-001`) are
 * all employee-ID strings. Migrations 005 and 006 typed the booking audit
 * `user_id`/`cancelled_by` and the `bookings.user_id` as UUID, which rejected
 * every real identity at insert time (and would have failed the same-
 * transaction audit write next, BR4.1).
 *
 * The columns become TEXT so callers keep passing the AuthUnit identifier
 * unchanged. Rooms stay UUID: they are RoomUnit's identity (migration 004)
 * and are boundary-validated as UUIDs.
 */
export const id = '007_user_id_text';

export async function up(client: MigrationClient): Promise<void> {
  await client.query('ALTER TABLE bookings ALTER COLUMN user_id TYPE text USING user_id::text;');
  await client.query('ALTER TABLE audit_log ALTER COLUMN user_id TYPE text USING user_id::text;');
  await client.query(
    'ALTER TABLE audit_log ALTER COLUMN cancelled_by TYPE text USING cancelled_by::text;',
  );
}

export async function down(client: MigrationClient): Promise<void> {
  // Down is best-effort: rows holding non-UUID identities (any real booking)
  // cannot be cast back, so restore the original types without USING and let
  // PostgreSQL fail loudly if the data does not round-trip.
  await client.query('ALTER TABLE bookings ALTER COLUMN user_id TYPE uuid;');
  await client.query('ALTER TABLE audit_log ALTER COLUMN user_id TYPE uuid;');
  await client.query('ALTER TABLE audit_log ALTER COLUMN cancelled_by TYPE uuid;');
}