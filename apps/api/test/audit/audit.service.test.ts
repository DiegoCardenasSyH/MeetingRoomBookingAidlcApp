import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client } from 'pg';
import type { Logger } from 'pino';
import { IDS, connectTestDb, utc, withRollback } from './helpers.js';
import { AuditService, type AuditEvent } from '../../src/audit/audit.service.js';

/**
 * Service-layer tests for `AuditServiceV1.logEvent` (plan Step 8,
 * test-after: the service is implemented). The caller's transaction
 * connection is a real connection from the test PostgreSQL instance
 * (DATABASE_URL): the fail-fast test wraps the call in a transaction and
 * asserts the throw propagates (BR1.3). Logging is a thin test double
 * capturing the `audit_write` line's fields.
 */
describe('AuditService.logEvent', () => {
  let client: Client;

  beforeAll(async () => {
    client = await connectTestDb();
  });

  afterAll(async () => {
    await client.end();
  });

  /** Thin logging double capturing every structured line's fields. */
  function captureLogger(): { lines: Record<string, unknown>[]; logger: Logger } {
    const lines: Record<string, unknown>[] = [];
    return {
      lines,
      logger: {
        info: (obj: Record<string, unknown>) => lines.push(obj),
      } as unknown as Logger,
    };
  }

  it('records a BookingCreated event as the correct row and emits the inserted line (AC5.3.1, BR1.1)', async () => {
    await withRollback(client, async () => {
      const { lines, logger } = captureLogger();
      const service = new AuditService(client, { logger, tableName: 'audit_log' });

      const event: AuditEvent = {
        eventType: 'BookingCreated',
        bookingId: 'booking-1',
        roomId: IDS.room1,
        userId: IDS.userA,
        startTime: utc('2026-12-14T10:00:00Z'),
        endTime: utc('2026-12-14T11:00:00Z'),
        idempotencyKey: IDS.key1,
      };
      await service.logEvent(event, { requestId: 'req-1' });

      const stored = await client.query(
        `SELECT user_id, action, room_id, start_time, end_time, idempotency_key,
                cancelled_by, reason FROM audit_log WHERE idempotency_key = $1;`,
        [IDS.key1],
      );
      expect(stored.rows).toHaveLength(1);
      expect(stored.rows[0]).toMatchObject({
        user_id: IDS.userA,
        action: 'BookingCreated',
        room_id: IDS.room1,
        idempotency_key: IDS.key1,
        cancelled_by: null,
        reason: null,
      });

      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({
        signal: 'audit_write',
        event_type: 'BookingCreated',
        booking_id: 'booking-1',
        outcome: 'inserted',
        error_code: null,
        request_id: 'req-1',
      });
      expect(lines[0].duration_ms).toEqual(expect.any(Number));
    });
  });

  it('records an admin-override cancellation with the canceller and reason, and never echoes reason into the log line (AC5.2.3, BR1.7)', async () => {
    await withRollback(client, async () => {
      const { lines, logger } = captureLogger();
      const service = new AuditService(client, { logger, tableName: 'audit_log' });

      const event: AuditEvent = {
        eventType: 'BookingCancelled',
        bookingId: 'booking-2',
        roomId: IDS.room2,
        userId: IDS.userA,
        startTime: utc('2026-12-14T12:00:00Z'),
        endTime: utc('2026-12-14T13:00:00Z'),
        cancelledBy: IDS.adminUser,
        reason: 'Emergency maintenance',
      };
      await service.logEvent(event);

      const stored = await client.query(
        `SELECT user_id, action, room_id, cancelled_by, reason, idempotency_key
         FROM audit_log WHERE room_id = $1 AND action = 'BookingCancelled';`,
        [IDS.room2],
      );
      expect(stored.rows).toHaveLength(1);
      expect(stored.rows[0]).toMatchObject({
        user_id: IDS.userA,
        action: 'BookingCancelled',
        cancelled_by: IDS.adminUser,
        reason: 'Emergency maintenance',
        idempotency_key: null,
      });

      // The write line records the event and outcome — never the reason text.
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({
        signal: 'audit_write',
        event_type: 'BookingCancelled',
        outcome: 'inserted',
      });
      expect(JSON.stringify(lines[0])).not.toContain('Emergency maintenance');
      expect(lines[0]).not.toHaveProperty('reason');
    });
  });

  it('fails fast on insert failure: throws, emits insert_failed, exactly one attempt (BR1.3, Q1=A)', async () => {
    const { lines, logger } = captureLogger();
    let insertAttempts = 0;
    const countingClient = {
      query: async (text: string, values?: readonly unknown[]) => {
        if (text.includes('INSERT INTO')) {
          insertAttempts += 1;
        }
        return client.query(text, values);
      },
    };
    const service = new AuditService(countingClient, { logger, tableName: 'audit_log' });

    const duplicate: AuditEvent = {
      eventType: 'BookingCreated',
      bookingId: 'booking-3',
      roomId: IDS.room1,
      userId: IDS.userA,
      startTime: utc('2026-12-14T10:00:00Z'),
      endTime: utc('2026-12-14T11:00:00Z'),
      idempotencyKey: IDS.key1,
    };

    await withRollback(client, async () => {
      // Seed inside the rolled-back transaction: the unique index sees the
      // transaction's own uncommitted insert, so logging the same
      // idempotency key again is a real insert failure — and no row is ever
      // committed (tests never commit).
      await client.query(
        `INSERT INTO audit_log (user_id, action, room_id, start_time, end_time, idempotency_key)
         VALUES ($1, 'BookingCreated', $2, $3, $4, $5);`,
        [IDS.userA, IDS.room1, utc('2026-12-14T10:00:00Z'), utc('2026-12-14T11:00:00Z'), IDS.key1],
      );

      await expect(service.logEvent(duplicate)).rejects.toMatchObject({ code: '23505' });
    });

    // Exactly one attempt: no retry, no fallback (Q1=A, BR1.3).
    expect(insertAttempts).toBe(1);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      signal: 'audit_write',
      event_type: 'BookingCreated',
      booking_id: 'booking-3',
      outcome: 'insert_failed',
      error_code: '23505',
    });
  });
});
