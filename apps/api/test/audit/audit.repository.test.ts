import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client } from 'pg';
import {
  IDS,
  connectTestDb,
  expectCheckViolation,
  utc,
  withRollback,
  withSavepoint,
} from './helpers.js';
import { selectAuditRows } from '../../src/audit/audit.repository.js';

/**
 * Schema-layer tests for the `audit_log` table (plan Step 4, test-after:
 * migration 005 is complete). These run against a real PostgreSQL 16
 * container so CHECK constraints, the UNIQUE index on `idempotency_key` and
 * the ORDER BY/OFFSET behaviour are exercised on the real engine. Rows are
 * written inside transactions that are rolled back — tests never commit.
 */
describe('audit_log schema', () => {
  let client: Client;

  beforeAll(async () => {
    client = await connectTestDb();
  });

  afterAll(async () => {
    await client.end();
  });

  it('accepts a valid BookingCreated row and generates audit_id and timestamp (BR1.1)', async () => {
    await withRollback(client, async () => {
      const inserted = await client.query(
        `INSERT INTO audit_log (user_id, action, room_id, start_time, end_time, idempotency_key)
         VALUES ($1, 'BookingCreated', $2, $3, $4, $5)
         RETURNING audit_id, user_id, action, room_id, start_time, end_time,
                   idempotency_key, cancelled_by, reason, "timestamp";`,
        [IDS.userA, IDS.room1, utc('2026-12-14T10:00:00Z'), utc('2026-12-14T11:00:00Z'), IDS.key1],
      );
      const row = inserted.rows[0];
      expect(row.user_id).toBe(IDS.userA);
      expect(row.action).toBe('BookingCreated');
      expect(row.room_id).toBe(IDS.room1);
      expect(row.start_time.toISOString()).toBe('2026-12-14T10:00:00.000Z');
      expect(row.end_time.toISOString()).toBe('2026-12-14T11:00:00.000Z');
      expect(row.idempotency_key).toBe(IDS.key1);
      expect(row.cancelled_by).toBeNull();
      expect(row.reason).toBeNull();
      // Persistence-layer generated values (entities.md: audit_id, timestamp).
      expect(row.audit_id).toEqual(expect.any(String));
      expect(row.timestamp).toBeInstanceOf(Date);
    });
  });

  it('accepts a valid BookingCancelled row with cancelled_by and an optional reason (BR1.2, BR1.7)', async () => {
    await withRollback(client, async () => {
      // Admin override with a reason.
      const withReason = await client.query(
        `INSERT INTO audit_log (user_id, action, room_id, start_time, end_time, cancelled_by, reason)
         VALUES ($1, 'BookingCancelled', $2, $3, $4, $5, $6)
         RETURNING cancelled_by, reason, idempotency_key;`,
        [
          IDS.userA,
          IDS.room1,
          utc('2026-12-14T10:00:00Z'),
          utc('2026-12-14T11:00:00Z'),
          IDS.adminUser,
          'Double-booked by facilities',
        ],
      );
      expect(withReason.rows[0]).toMatchObject({
        cancelled_by: IDS.adminUser,
        reason: 'Double-booked by facilities',
        idempotency_key: null,
      });

      // Owner self-cancellation: reason is optional and stays null.
      const withoutReason = await client.query(
        `INSERT INTO audit_log (user_id, action, room_id, start_time, end_time, cancelled_by)
         VALUES ($1, 'BookingCancelled', $2, $3, $4, $1)
         RETURNING cancelled_by, reason;`,
        [IDS.userB, IDS.room2, utc('2026-12-14T12:00:00Z'), utc('2026-12-14T13:00:00Z')],
      );
      expect(withoutReason.rows[0]).toMatchObject({ cancelled_by: IDS.userB, reason: null });
    });
  });

  it('rejects invalid event shapes via the CHECK constraints (BR1.1, BR1.2, BR1.7)', async () => {
    await withRollback(client, async () => {
      // BookingCreated forbids reason (and cancelled_by); requires idempotency_key.
      await withSavepoint(client, 'created_with_reason', async () => {
        await expectCheckViolation(() =>
          client.query(
            `INSERT INTO audit_log (user_id, action, room_id, start_time, end_time, idempotency_key, reason)
             VALUES ($1, 'BookingCreated', $2, $3, $4, $5, 'not allowed on creations');`,
            [
              IDS.userA,
              IDS.room1,
              utc('2026-12-14T10:00:00Z'),
              utc('2026-12-14T11:00:00Z'),
              IDS.key1,
            ],
          ),
        );
      });

      // BookingCancelled requires cancelled_by.
      await withSavepoint(client, 'cancelled_without_canceller', async () => {
        await expectCheckViolation(() =>
          client.query(
            `INSERT INTO audit_log (user_id, action, room_id, start_time, end_time)
             VALUES ($1, 'BookingCancelled', $2, $3, $4);`,
            [IDS.userA, IDS.room1, utc('2026-12-14T10:00:00Z'), utc('2026-12-14T11:00:00Z')],
          ),
        );
      });
    });
  });

  it('selects with AND-combined filters, newest-first order and pagination (BR2.1, BR2.2)', async () => {
    await withRollback(client, async () => {
      // Seed three rows with distinct actions, rooms and commit times.
      await client.query(
        `INSERT INTO audit_log (user_id, action, room_id, start_time, end_time, idempotency_key, "timestamp")
         VALUES ($1, 'BookingCreated', $2, $3, $4, $5, $6);`,
        [
          IDS.userA,
          IDS.room1,
          utc('2026-12-14T10:00:00Z'),
          utc('2026-12-14T11:00:00Z'),
          IDS.key1,
          utc('2026-12-14T09:00:00Z'),
        ],
      );
      await client.query(
        `INSERT INTO audit_log (user_id, action, room_id, start_time, end_time, cancelled_by, "timestamp")
         VALUES ($1, 'BookingCancelled', $2, $3, $4, $1, $5);`,
        [
          IDS.userA,
          IDS.room1,
          utc('2026-12-14T10:00:00Z'),
          utc('2026-12-14T11:00:00Z'),
          utc('2026-12-14T08:00:00Z'),
        ],
      );
      await client.query(
        `INSERT INTO audit_log (user_id, action, room_id, start_time, end_time, cancelled_by, "timestamp")
         VALUES ($1, 'BookingCancelled', $2, $3, $4, $1, $5);`,
        [
          IDS.userB,
          IDS.room2,
          utc('2026-12-14T12:00:00Z'),
          utc('2026-12-14T13:00:00Z'),
          utc('2026-12-14T07:00:00Z'),
        ],
      );

      // Filters combine additively: action AND room (BR2.2) — only room1's
      // cancellation matches, not room2's.
      const filtered = await client.query(
        `SELECT action, room_id, "timestamp" FROM audit_log
         WHERE action = $1 AND room_id = $2
         ORDER BY "timestamp" DESC
         LIMIT $3 OFFSET $4;`,
        ['BookingCancelled', IDS.room1, 10, 0],
      );
      expect(filtered.rows).toHaveLength(1);
      expect(filtered.rows[0].room_id).toBe(IDS.room1);

      // Newest-first order across all rows (BR2.1).
      const ordered = await client.query(
        'SELECT "timestamp" FROM audit_log ORDER BY "timestamp" DESC;',
      );
      const times = ordered.rows.map((row) => row.timestamp.toISOString());
      expect(times).toEqual([...times].sort().reverse());

      // Offset pagination slices the ordered set.
      const page = await client.query(
        'SELECT "timestamp" FROM audit_log ORDER BY "timestamp" DESC LIMIT $1 OFFSET $2;',
        [2, 1],
      );
      expect(page.rows.map((row) => row.timestamp.toISOString())).toEqual(times.slice(1, 3));
    });
  });
});

/**
 * Repository-function tests (plan Step 6, test-after: selectAuditRows is
 * implemented). The INSERT path under test here is exercised through the
 * service-layer tests (Step 8); seeding uses raw parameterized INSERTs with
 * explicit UTC timestamps so ordering and date-bound behaviour are
 * deterministic inside one rolled-back transaction.
 */
describe('selectAuditRows', () => {
  let client: Client;

  beforeAll(async () => {
    client = await connectTestDb();
  });

  afterAll(async () => {
    await client.end();
  });

  /** Seeds four rows across two days, two rooms, two users and both actions. */
  async function seedSpread(): Promise<void> {
    await client.query(
      `INSERT INTO audit_log (user_id, action, room_id, start_time, end_time, idempotency_key, "timestamp")
       VALUES ($1, 'BookingCreated', $2, $3, $4, $5, $6);`,
      [
        IDS.userA,
        IDS.room1,
        utc('2026-12-14T10:00:00Z'),
        utc('2026-12-14T11:00:00Z'),
        IDS.key1,
        utc('2026-12-13T09:00:00Z'),
      ],
    );
    await client.query(
      `INSERT INTO audit_log (user_id, action, room_id, start_time, end_time, cancelled_by, "timestamp")
       VALUES ($1, 'BookingCancelled', $2, $3, $4, $1, $5);`,
      [
        IDS.userA,
        IDS.room1,
        utc('2026-12-14T10:00:00Z'),
        utc('2026-12-14T11:00:00Z'),
        utc('2026-12-14T08:00:00Z'),
      ],
    );
    await client.query(
      `INSERT INTO audit_log (user_id, action, room_id, start_time, end_time, cancelled_by, reason, "timestamp")
       VALUES ($1, 'BookingCancelled', $2, $3, $4, $1, 'Admin override', $5);`,
      [
        IDS.userB,
        IDS.room2,
        utc('2026-12-14T12:00:00Z'),
        utc('2026-12-14T13:00:00Z'),
        utc('2026-12-14T23:59:59Z'),
      ],
    );
    await client.query(
      `INSERT INTO audit_log (user_id, action, room_id, start_time, end_time, idempotency_key, "timestamp")
       VALUES ($1, 'BookingCreated', $2, $3, $4, $5, $6);`,
      [
        IDS.userB,
        IDS.room2,
        utc('2026-12-15T01:00:00Z'),
        utc('2026-12-15T02:00:00Z'),
        IDS.key2,
        utc('2026-12-15T01:00:00Z'),
      ],
    );
  }

  it('AND-combines action and room filters and applies inclusive date bounds (BR2.2)', async () => {
    await withRollback(client, async () => {
      await seedSpread();

      // action AND room: only room1's cancellation matches — room2's
      // cancellation and room1's creation are both excluded (AND, not OR).
      const filtered = await selectAuditRows(
        client,
        { action: 'BookingCancelled', roomId: IDS.room1 },
        { page: 1, pageSize: 50 },
        'audit_log',
      );
      expect(filtered.rows).toHaveLength(1);
      expect(filtered.rows[0].room_id).toBe(IDS.room1);
      expect(filtered.rows[0].action).toBe('BookingCancelled');
      expect(filtered.total).toBe(1);

      // startDate/endDate bound the commit timestamp by date, both inclusive:
      // the 08:00Z and 23:59:59Z rows of 2026-12-14 match; the 13th and 15th
      // do not.
      const dateBounded = await selectAuditRows(
        client,
        { startDate: '2026-12-14', endDate: '2026-12-14' },
        { page: 1, pageSize: 50 },
        'audit_log',
      );
      expect(dateBounded.total).toBe(2);
      expect(dateBounded.rows.map((row) => row.timestamp.toISOString())).toEqual([
        '2026-12-14T23:59:59.000Z',
        '2026-12-14T08:00:00.000Z',
      ]);
    });
  });

  it('returns an empty array and total 0 when nothing matches (WF3 step 7)', async () => {
    await withRollback(client, async () => {
      await seedSpread();
      const empty = await selectAuditRows(
        client,
        { userId: '99999999-9999-4999-8999-999999999999' },
        { page: 1, pageSize: 50 },
        'audit_log',
      );
      expect(empty.rows).toEqual([]);
      expect(empty.total).toBe(0);
    });
  });

  it('orders newest first over the (timestamp DESC) index (BR2.1)', async () => {
    await withRollback(client, async () => {
      await seedSpread();
      const result = await selectAuditRows(client, {}, { page: 1, pageSize: 50 }, 'audit_log');
      const times = result.rows.map((row) => row.timestamp.toISOString());
      expect(times).toEqual([
        '2026-12-15T01:00:00.000Z',
        '2026-12-14T23:59:59.000Z',
        '2026-12-14T08:00:00.000Z',
        '2026-12-13T09:00:00.000Z',
      ]);
    });
  });

  it('slices pages with the default pageSize of 50 and reports the filtered total (BR2.1)', async () => {
    await withRollback(client, async () => {
      // 52 BookingCreated rows: page 1 carries 50, page 2 the remaining 2.
      const values: string[] = [];
      const params: unknown[] = [
        IDS.userA,
        IDS.room1,
        utc('2026-12-14T10:00:00Z'),
        utc('2026-12-14T11:00:00Z'),
      ];
      for (let i = 0; i < 52; i += 1) {
        const keyParam = params.length + 1;
        const tsParam = keyParam + 1;
        const key = `88888888-8888-4888-8888-${String(i).padStart(12, '0')}`;
        values.push(`($1, 'BookingCreated', $2, $3, $4, $${keyParam}, $${tsParam})`);
        params.push(key, utc('2026-12-14T10:00:00Z'));
      }
      await client.query(
        `INSERT INTO audit_log (user_id, action, room_id, start_time, end_time, idempotency_key, "timestamp")
         VALUES ${values.join(', ')};`,
        params,
      );

      const firstPage = await selectAuditRows(
        client,
        { action: 'BookingCreated' },
        { page: 1, pageSize: 50 },
        'audit_log',
      );
      expect(firstPage.rows).toHaveLength(50);
      expect(firstPage.total).toBe(52);

      const secondPage = await selectAuditRows(
        client,
        { action: 'BookingCreated' },
        { page: 2, pageSize: 50 },
        'audit_log',
      );
      expect(secondPage.rows).toHaveLength(2);
      expect(secondPage.total).toBe(52);
    });
  });
});
