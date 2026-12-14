import type { AuditDbRow } from './audit.repository.js';

/**
 * Public AuditLogEntry shape (Contract 7, `AuditLogEntry` schema): the API
 * representation of one immutable audit row (FR6.2). Timestamps are
 * serialized as ISO-8601 UTC strings; `cancelledBy`/`reason` appear only on
 * cancellation entries (BR1.7) and `idempotencyKey` only on creation entries
 * (BR1.1).
 */
export interface AuditLogEntry {
  auditId: string;
  userId: string;
  action: 'BookingCreated' | 'BookingCancelled';
  roomId: string;
  startTime: string;
  endTime: string;
  timestamp: string;
  cancelledBy?: string;
  reason?: string;
  idempotencyKey?: string;
}

/**
 * Maps one database row of the audit table to its Contract 7 API shape.
 * Pure mapping only — no validation happens here; the route layer validates
 * query parameters before any row exists (NFR2.7).
 */
export function mapAuditRow(row: AuditDbRow): AuditLogEntry {
  const entry: AuditLogEntry = {
    auditId: row.audit_id,
    userId: row.user_id,
    action: row.action,
    roomId: row.room_id,
    startTime: row.start_time.toISOString(),
    endTime: row.end_time.toISOString(),
    timestamp: row.timestamp.toISOString(),
  };

  if (row.cancelled_by !== null) {
    entry.cancelledBy = row.cancelled_by;
  }
  if (row.reason !== null) {
    entry.reason = row.reason;
  }
  if (row.idempotency_key !== null) {
    entry.idempotencyKey = row.idempotency_key;
  }

  return entry;
}
