import type { QueryResult } from 'pg';

/**
 * The minimal connection surface the audit repository needs. Satisfied by a
 * `pg.PoolClient` (the booking transaction's connection — Contract 4
 * same-transaction insert) and by a `pg.Pool`-acquired client for reads.
 */
export interface QueryableClient {
  query(text: string, values?: readonly unknown[]): Promise<QueryResult>;
}

/**
 * The two audited event kinds. Values are only ever added, never renamed or
 * removed (entities.md `AuditLog.action`).
 */
export type AuditAction = 'BookingCreated' | 'BookingCancelled';

/**
 * One row of the `audit_log` table as returned by PostgreSQL (snake_case
 * column names; timestamps arrive as `Date` objects via the pg driver).
 */
export interface AuditDbRow {
  audit_id: string;
  user_id: string;
  action: AuditAction;
  room_id: string;
  start_time: Date;
  end_time: Date;
  idempotency_key: string | null;
  cancelled_by: string | null;
  reason: string | null;
  timestamp: Date;
}

/** Optional filters for the admin audit query (BR2.2 — optional, AND-combined). */
export interface AuditFilters {
  action?: AuditAction;
  userId?: string;
  roomId?: string;
  /** Inclusive lower bound on the entry `timestamp` (date precision). */
  startDate?: string;
  /** Inclusive upper bound on the entry `timestamp` (date precision). */
  endDate?: string;
}

/** Offset pagination parameters (BR2.1 — `page` starts at 1). */
export interface AuditPage {
  page: number;
  pageSize: number;
}

/** Result of a filtered, paginated audit query: one page of rows plus the filtered total. */
export interface AuditQueryResult {
  rows: AuditDbRow[];
  total: number;
}

/**
 * Guards the one identifier that cannot be a query parameter: the table name
 * comes from module configuration (`AUDIT_LOG_TABLE`), never from user
 * input, and is validated to a plain SQL identifier before interpolation
 * (NFR2.7: parameterized-only access — identifiers are the exception and are
 * strictly validated instead).
 */
function assertSafeIdentifier(tableName: string): void {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(tableName)) {
    throw new Error(`Invalid audit table name: ${tableName}`);
  }
}

/**
 * A row prepared for insertion. The service layer maps each `AuditEvent`
 * variant onto this shape; `audit_id` and `timestamp` are assigned by the
 * persistence layer (column defaults), never by callers.
 */
export interface AuditInsertRow {
  userId: string;
  action: AuditAction;
  roomId: string;
  startTime: Date;
  endTime: Date;
  idempotencyKey: string | null;
  cancelledBy: string | null;
  reason: string | null;
}

/**
 * Inserts one immutable audit row (FR6.1, FR6.2). The statement runs on the
 * **caller's connection** — for `BookingCreated`/`BookingCancelled` events
 * that is the booking transaction's own client, so the audit row commits
 * (or rolls back) together with the booking row (Contract 4, BR1.1, BR1.2,
 * BR1.3, NFR3.1).
 *
 * There is deliberately no UPDATE and no DELETE function in this module
 * (BR1.4): audit rows are append-only, enforced additionally by the
 * application role's INSERT + SELECT-only grants
 * (src/db/roles/005-audit-role.sql). Every value is parameterized (NFR2.7 —
 * no string-built SQL anywhere in the module).
 */
export async function insertAuditRow(
  conn: QueryableClient,
  row: AuditInsertRow,
  tableName: string,
): Promise<void> {
  assertSafeIdentifier(tableName);
  await conn.query(
    `INSERT INTO ${tableName}
       (user_id, action, room_id, start_time, end_time, idempotency_key, cancelled_by, reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8);`,
    [
      row.userId,
      row.action,
      row.roomId,
      row.startTime,
      row.endTime,
      row.idempotencyKey,
      row.cancelledBy,
      row.reason,
    ],
  );
}

/**
 * Selects audit rows for the admin query (FR6.2, BR2.1, BR2.2): optional
 * filters AND-combined, ordered newest first over the `(timestamp DESC)`
 * index (Q2=A of NFR design), sliced with offset pagination. A
 * parameterized `COUNT(*)` over the same predicate supplies `total` for the
 * Contract 7 `Pagination` object. `page` starts at 1. Runs on a
 * pool-acquired client supplied by the caller (reads use the monolith's
 * shared pool — no dedicated audit pool, Q6=A).
 */
export async function selectAuditRows(
  conn: QueryableClient,
  filters: AuditFilters,
  page: AuditPage,
  tableName: string,
): Promise<AuditQueryResult> {
  assertSafeIdentifier(tableName);
  const values: unknown[] = [];
  const predicates: string[] = [];

  if (filters.action !== undefined) {
    values.push(filters.action);
    predicates.push(`action = $${values.length}`);
  }
  if (filters.userId !== undefined) {
    values.push(filters.userId);
    predicates.push(`user_id = $${values.length}`);
  }
  if (filters.roomId !== undefined) {
    values.push(filters.roomId);
    predicates.push(`room_id = $${values.length}`);
  }
  if (filters.startDate !== undefined) {
    values.push(filters.startDate);
    predicates.push(`"timestamp" >= ($${values.length})::date`);
  }
  if (filters.endDate !== undefined) {
    values.push(filters.endDate);
    // endDate is an inclusive date bound: everything up to (but not
    // including) the following day (BR2.2 "bound the entry timestamp by
    // date").
    predicates.push(`"timestamp" < (($${values.length})::date + interval '1 day')`);
  }

  const whereClause = predicates.length > 0 ? `WHERE ${predicates.join(' AND ')}` : '';
  const offset = (page.page - 1) * page.pageSize;

  const rows = await conn.query(
    `SELECT audit_id, user_id, action, room_id, start_time, end_time,
            idempotency_key, cancelled_by, reason, "timestamp"
     FROM ${tableName}
     ${whereClause}
     ORDER BY "timestamp" DESC
     LIMIT $${values.length + 1} OFFSET $${values.length + 2};`,
    [...values, page.pageSize, offset],
  );

  const count = await conn.query(
    `SELECT COUNT(*)::int AS total FROM ${tableName} ${whereClause};`,
    values,
  );

  return {
    rows: rows.rows as AuditDbRow[],
    total: count.rows[0].total as number,
  };
}
