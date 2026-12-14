import type { MigrationClient } from './index.js';

/**
 * Migration 006 — creates the booking data model (FR3.2, FR3.3, FR3.5,
 * FR3.6, FR3.8, entities.md, Q1).
 *
 * - `bookings` — the core record: room + user + UTC half-open range at minute
 *   precision, `confirmed`/`cancelled` status, permanent idempotency key and
 *   the optional immutable cancellation reason (BR2.4). Room and user are
 *   referenced by ID only (owned by RoomUnit/AuthUnit); no FK constraints.
 * - The exclusion constraint `EXCLUDE USING gist (room_id WITH =,
 *   tstzrange(start_time, end_time) WITH &&) WHERE (status = 'confirmed')`
 *   makes concurrent double-bookings impossible even when two requests race
 *   (BR1.3 concurrency backstop, NFR3.2). `btree_gist` provides the equality
 *   operator class for the UUID column.
 * - The unique index on `(idempotency_key)` enforces BR1.5; keys are never
 *   purged, so the index is permanent.
 * - `business_hours_config` / `rate_limit_config` — singleton rows, seeded
 *   with the BR4.2 defaults (Mon–Fri 08:00–18:00, UTC; 10 requests per 60 s).
 * - `holidays` — the admin-managed non-business-day calendar (BR4.3).
 */
export const id = '006_create_booking_tables';

export async function up(client: MigrationClient): Promise<void> {
  await client.query('CREATE EXTENSION IF NOT EXISTS btree_gist;');

  await client.query(`
    CREATE TABLE bookings (
      booking_id          UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
      room_id             UUID          NOT NULL,
      user_id             UUID          NOT NULL,
      start_time          TIMESTAMPTZ   NOT NULL
        CHECK (start_time = date_trunc('minute', start_time)),
      end_time            TIMESTAMPTZ   NOT NULL
        CHECK (end_time = date_trunc('minute', end_time)),
      status              TEXT          NOT NULL DEFAULT 'confirmed'
        CHECK (status IN ('confirmed', 'cancelled')),
      idempotency_key     UUID          NOT NULL DEFAULT gen_random_uuid(),
      cancellation_reason VARCHAR(500),
      created_at          TIMESTAMPTZ   NOT NULL DEFAULT now(),
      CHECK (end_time > start_time)
    );
  `);

  // BR1.3 concurrency backstop: only confirmed bookings block a room's time.
  await client.query(`
    ALTER TABLE bookings
      ADD CONSTRAINT bookings_no_overlapping_confirmed
      EXCLUDE USING gist (
        room_id WITH =,
        tstzrange(start_time, end_time) WITH &&
      )
      WHERE (status = 'confirmed');
  `);

  // BR1.5: idempotency keys are unique for the life of the system.
  await client.query(
    'CREATE UNIQUE INDEX bookings_idempotency_key_unique ON bookings (idempotency_key);',
  );

  await client.query(`
    CREATE TABLE business_hours_config (
      config_key  TEXT PRIMARY KEY,
      days        TEXT[] NOT NULL,
      start_time  TEXT   NOT NULL,
      end_time    TEXT   NOT NULL,
      timezone    TEXT   NOT NULL
    );
  `);

  await client.query(`
    CREATE TABLE holidays (
      holiday_date DATE          PRIMARY KEY,
      name         VARCHAR(200)  NOT NULL
    );
  `);

  await client.query(`
    CREATE TABLE rate_limit_config (
      config_key          TEXT    PRIMARY KEY,
      requests_per_minute INTEGER NOT NULL CHECK (requests_per_minute >= 1),
      window_seconds      INTEGER NOT NULL CHECK (window_seconds >= 1)
    );
  `);

  // Singleton seeds — the BR4.2 / entities.md defaults.
  await client.query(`
    INSERT INTO business_hours_config (config_key, days, start_time, end_time, timezone)
    VALUES ('business-hours', ARRAY['monday','tuesday','wednesday','thursday','friday'], '08:00', '18:00', 'UTC');
  `);

  await client.query(`
    INSERT INTO rate_limit_config (config_key, requests_per_minute, window_seconds)
    VALUES ('rate-limit', 10, 60);
  `);
}

export async function down(client: MigrationClient): Promise<void> {
  await client.query('DROP TABLE IF EXISTS rate_limit_config;');
  await client.query('DROP TABLE IF EXISTS holidays;');
  await client.query('DROP TABLE IF EXISTS business_hours_config;');
  await client.query('DROP TABLE IF EXISTS bookings;');
}
