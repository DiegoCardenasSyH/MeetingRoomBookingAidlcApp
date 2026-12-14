import type { MigrationClient } from './index.js';

/**
 * Migration 005 — creates the `audit_log` table (FR6.1, FR6.2, BR1.1–BR1.4,
 * BR1.7, BR2.1).
 *
 * One immutable row per successful booking state change (created or
 * cancelled), written by AuditServiceV1.logEvent inside the booking
 * transaction (Contract 4). Distinct from the auth-event `audit_logs` table
 * of migration 003: this table records booking lifecycle events only.
 *
 * Shape constraints (entities.md `entity_constraints`):
 * - `BookingCreated` requires `idempotency_key` and forbids `cancelled_by`
 *   and `reason` (BR1.1).
 * - `BookingCancelled` forbids `idempotency_key`, requires `cancelled_by`;
 *   `reason` is optional (admin override only) (BR1.2, BR1.7).
 * - `start_time < end_time` (FR3.6 semantics on the copied window).
 * - `idempotency_key` is UNIQUE: one audit row per idempotent creation.
 * - Immutability is enforced by the privilege model, not this migration:
 *   the application role holds INSERT + SELECT only (see
 *   `src/db/roles/005-audit-role.sql`, BR1.4).
 */
export const id = '005_create_audit_log';

export async function up(client: MigrationClient): Promise<void> {
  await client.query(`
    CREATE TABLE audit_log (
      audit_id        UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id         UUID        NOT NULL,
      action          TEXT        NOT NULL
                      CHECK (action IN ('BookingCreated', 'BookingCancelled')),
      room_id         UUID        NOT NULL,
      start_time      TIMESTAMPTZ NOT NULL,
      end_time        TIMESTAMPTZ NOT NULL,
      idempotency_key UUID        UNIQUE,
      cancelled_by    UUID,
      reason          TEXT,
      "timestamp"     TIMESTAMPTZ NOT NULL DEFAULT now(),
      CONSTRAINT audit_log_event_shape CHECK (
        (action = 'BookingCreated'
           AND idempotency_key IS NOT NULL
           AND cancelled_by IS NULL
           AND reason IS NULL)
        OR (action = 'BookingCancelled'
           AND idempotency_key IS NULL
           AND cancelled_by IS NOT NULL)
      ),
      CONSTRAINT audit_log_window_order CHECK (start_time < end_time)
    );
  `);

  // Newest-first pagination for GET /audit (BR2.1, Q2=A of NFR design):
  // a single-column descending index on the commit timestamp.
  await client.query('CREATE INDEX idx_audit_log_timestamp ON audit_log ("timestamp" DESC);');
}

export async function down(client: MigrationClient): Promise<void> {
  await client.query('DROP TABLE IF EXISTS audit_log;');
}
