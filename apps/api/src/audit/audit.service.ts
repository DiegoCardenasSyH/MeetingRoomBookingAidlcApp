import type { Logger } from 'pino';
import { insertAuditRow, type AuditInsertRow, type QueryableClient } from './audit.repository.js';

/**
 * AuditEvent — Contract 4 payload (AuditUnit → BookingUnit boundary).
 *
 * The envelope is minimal: no timestamp or metadata — the persistence layer
 * assigns `audit_id` and `timestamp` inside the booking transaction
 * (entities.md `AuditLog.timestamp`, generated).
 */
export type AuditEvent =
  | {
      eventType: 'BookingCreated';
      bookingId: string;
      roomId: string;
      userId: string;
      startTime: Date;
      endTime: Date;
      idempotencyKey: string;
    }
  | {
      eventType: 'BookingCancelled';
      bookingId: string;
      roomId: string;
      userId: string;
      startTime: Date;
      endTime: Date;
      cancelledBy: string;
      reason?: string;
    };

/**
 * AuditServiceV1 — Contract 4 (AuditUnit provides, BookingUnit consumes).
 *
 * Interface versions live in code: breaking changes introduce
 * `AuditServiceV2` and deprecate this one over two releases. Event types are
 * only ever added, never removed (Contract ownership rules).
 */
export interface AuditServiceV1 {
  /**
   * Records one audit entry for a booking state change.
   *
   * Contract rules (Contract 4): called **within the same database
   * transaction** as the booking create/cancel (strong consistency, BR1.3);
   * an `AuditEvent` is logged only after the operation has been decided —
   * replays and rejected attempts never reach this call (BR1.6).
   */
  logEvent(event: AuditEvent): Promise<void>;
}

/** Context propagated onto the `audit_write` log line for correlation (observability-design.md). */
export interface AuditWriteContext {
  /** Correlation id shared with the booking operation's context. */
  requestId?: string;
}

/**
 * `AuditServiceV1` implementation.
 *
 * **Same-transaction contract (Contract 4, BR1.3)**: an instance is bound to
 * the caller's connection — BookingUnit constructs it around its open
 * transaction client, so `logEvent`'s single INSERT commits (or rolls back)
 * together with the booking row. A failure here propagates: the booking
 * transaction must roll back, a booking can never exist without its audit
 * entry.
 *
 * **Fail-fast, one attempt (BR1.3, Q1=A)**: the INSERT is attempted exactly
 * once. No retry, no buffering, no fallback — a failure throws to the
 * caller after emitting the `insert_failed` log line.
 *
 * **Immutability (BR1.4)**: the service only ever inserts. There is no
 * UPDATE or DELETE path anywhere in the module, and the application DB role
 * holds INSERT + SELECT only on the audit table
 * (src/db/roles/005-audit-role.sql).
 *
 * **Observability (NFR4.1)**: one structured `audit_write` log line per
 * call, success or failure, with `signal`, `event_type`, `booking_id`,
 * `outcome` (`inserted` | `insert_failed`), `error_code`, `duration_ms` and
 * `request_id`. The cancellation `reason` text is never echoed into the log
 * line (BR1.7 discipline — it lives only in the audit row).
 */
export class AuditService implements AuditServiceV1 {
  constructor(
    /**
     * The caller's transaction connection. Booked operations pass their own
     * `pg.PoolClient` so the audit insert shares the booking transaction
     * (Contract 4); reads never go through this class.
     */
    private readonly conn: QueryableClient,
    private readonly deps: {
      /** The monolith's structured logger (pino) for the `audit_write` line. */
      logger: Logger;
      /** Name of the audit table (module configuration `AUDIT_LOG_TABLE`). */
      tableName: string;
    },
  ) {}

  async logEvent(event: AuditEvent, context?: AuditWriteContext): Promise<void> {
    const startedAt = Date.now();
    const row = this.mapEventToRow(event);

    try {
      await insertAuditRow(this.conn, row, this.deps.tableName);
      this.emitWriteLine(event, 'inserted', null, Date.now() - startedAt, context);
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      this.emitWriteLine(event, 'insert_failed', errorCodeOf(error), durationMs, context);
      // Fail fast and loud: the error surfaces to the caller so the booking
      // transaction rolls back (BR1.3). Exactly one attempt was made.
      throw error;
    }
  }

  /**
   * Maps each `AuditEvent` variant onto the row shape the schema's CHECK
   * constraints encode (BR1.1, BR1.2, BR1.7): creations carry the
   * idempotency key and never a canceller or reason; cancellations carry the
   * canceller (owner or admin) and an optional admin-only reason, and never
   * an idempotency key.
   */
  private mapEventToRow(event: AuditEvent): AuditInsertRow {
    if (event.eventType === 'BookingCreated') {
      return {
        userId: event.userId,
        action: 'BookingCreated',
        roomId: event.roomId,
        startTime: event.startTime,
        endTime: event.endTime,
        idempotencyKey: event.idempotencyKey,
        cancelledBy: null,
        reason: null,
      };
    }

    return {
      userId: event.userId,
      action: 'BookingCancelled',
      roomId: event.roomId,
      startTime: event.startTime,
      endTime: event.endTime,
      idempotencyKey: null,
      cancelledBy: event.cancelledBy,
      reason: event.reason ?? null,
    };
  }

  /**
   * Emits the `audit_write` structured line (observability-design.md). The
   * reason text is deliberately absent (BR1.7): the audit row is the only
   * place it exists.
   */
  private emitWriteLine(
    event: AuditEvent,
    outcome: 'inserted' | 'insert_failed',
    errorCode: string | null,
    durationMs: number,
    context: AuditWriteContext | undefined,
  ): void {
    this.deps.logger.info({
      signal: 'audit_write',
      event_type: event.eventType,
      booking_id: event.bookingId,
      outcome,
      error_code: errorCode,
      duration_ms: durationMs,
      request_id: context?.requestId ?? null,
    });
  }
}

/** Extracts a stable error code for the `insert_failed` line (NFR2.8: driver detail goes to logs, not responses). */
function errorCodeOf(error: unknown): string | null {
  if (typeof error === 'object' && error !== null) {
    const candidate = error as { code?: unknown; name?: unknown };
    if (typeof candidate.code === 'string') {
      return candidate.code;
    }
    if (typeof candidate.name === 'string') {
      return candidate.name;
    }
  }
  return null;
}
