import type { Pool, PoolClient } from 'pg';
import type {
  BookingListParams,
  BookingPage,
  BookingRepository,
  NewBooking,
} from '../../../domain/repositories/BookingRepository.js';
import { mapBookingEntityRow } from '../../../domain/repositories/BookingRepository.js';
import type { QueryExecutor } from '../../../domain/repositories/RoomRepository.js';
import type { Booking } from '../../../domain/entities/Booking.js';
import {
  BookingOverlapError,
  IdempotencyKeyConflictError,
} from '../../../domain/errors/BookingErrors.js';

/** BR5.1 / SC-u4.2 hard cap — the repository clamps defensively as well as the boundary. */
const MAX_PAGE_SIZE = 100;

/**
 * PostgreSQL implementation of {@link BookingRepository}. Every statement is
 * parameterized (NFR2.6). Write-path methods accept an optional executor so
 * the booking write and the same-transaction audit event (BR4.1, Contract 4)
 * share one transaction; reads ride the shared pool created by the
 * composition root (D-1).
 *
 * Constraint mapping: the `bookings_no_overlapping_confirmed` exclusion
 * constraint (code `23P01`) surfaces as `BookingOverlapError` (BR1.3), the
 * unique `idempotency_key` index (code `23505`) as
 * `IdempotencyKeyConflictError` (BR1.5).
 */
export class PgBookingRepository implements BookingRepository {
  constructor(private readonly pool: Pool) {}

  async findById(bookingId: string, executor?: QueryExecutor): Promise<Booking | null> {
    const db = executor ?? this.pool;
    const result = await db.query(
      `SELECT booking_id, room_id, user_id, start_time, end_time, status,
              idempotency_key, cancellation_reason, created_at
       FROM bookings
       WHERE booking_id = $1
       LIMIT 1;`,
      [bookingId],
    );
    const row = result.rows[0];
    return row ? mapBookingEntityRow(row) : null;
  }

  async findByIdempotencyKey(
    idempotencyKey: string,
    executor?: QueryExecutor,
  ): Promise<Booking | null> {
    const db = executor ?? this.pool;
    const result = await db.query(
      `SELECT booking_id, room_id, user_id, start_time, end_time, status,
              idempotency_key, cancellation_reason, created_at
       FROM bookings
       WHERE idempotency_key = $1
       LIMIT 1;`,
      [idempotencyKey],
    );
    const row = result.rows[0];
    return row ? mapBookingEntityRow(row) : null;
  }

  async insertBooking(booking: NewBooking, executor?: QueryExecutor): Promise<Booking> {
    const db = executor ?? this.pool;
    try {
      const result = await db.query(
        `INSERT INTO bookings (room_id, user_id, start_time, end_time, idempotency_key)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING booking_id, room_id, user_id, start_time, end_time, status,
                   idempotency_key, cancellation_reason, created_at;`,
        [booking.roomId, booking.userId, booking.startTime, booking.endTime, booking.idempotencyKey],
      );
      return mapBookingEntityRow(result.rows[0] as Record<string, unknown>);
    } catch (error) {
      throw this.mapConstraintViolation(error);
    }
  }

  async cancelBooking(
    bookingId: string,
    reason: string | undefined,
    executor?: QueryExecutor,
  ): Promise<Booking | null> {
    const db = executor ?? this.pool;
    // COALESCE keeps the first recorded reason: the field is immutable after
    // cancellation (BR2.4). A re-cancel cannot rewrite it.
    const result = await db.query(
      `UPDATE bookings
       SET status = 'cancelled',
           cancellation_reason = COALESCE(cancellation_reason, $2)
       WHERE booking_id = $1
       RETURNING booking_id, room_id, user_id, start_time, end_time, status,
                 idempotency_key, cancellation_reason, created_at;`,
      [bookingId, reason ?? null],
    );
    const row = result.rows[0];
    return row ? mapBookingEntityRow(row) : null;
  }

  async listBookings(
    params: BookingListParams,
    executor?: QueryExecutor,
  ): Promise<BookingPage> {
    const db = executor ?? this.pool;
    const pageSize = Math.min(Math.max(params.pageSize, 1), MAX_PAGE_SIZE);
    const offset = (Math.max(params.page, 1) - 1) * pageSize;
    const conditions: string[] = [];
    const values: unknown[] = [];
    const scopeUserId = params.userId ?? null;
    const filterUserId = params.filterUserId ?? null;
    const effectiveUserId = scopeUserId ?? filterUserId;
    if (effectiveUserId !== null) {
      values.push(effectiveUserId);
      conditions.push(`user_id = $${values.length}`);
    }
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await db.query(
      `SELECT booking_id, room_id, user_id, start_time, end_time, status,
              idempotency_key, cancellation_reason, created_at
       FROM bookings
       ${whereClause}
       ORDER BY created_at DESC, booking_id
       LIMIT $${values.length + 1} OFFSET $${values.length + 2};`,
      [...values, pageSize, offset],
    );
    const total = await this.countBookings({ userId: scopeUserId, filterUserId });
    return { bookings: result.rows.map((row) => mapBookingEntityRow(row)), total };
  }

  async countBookings(
    params: Omit<BookingListParams, 'page' | 'pageSize'>,
  ): Promise<number> {
    const scopeUserId = params.userId ?? null;
    const filterUserId = params.filterUserId ?? null;
    const effectiveUserId = scopeUserId ?? filterUserId;
    if (effectiveUserId !== null) {
      const result = await this.pool.query(
        'SELECT count(*)::int AS total FROM bookings WHERE user_id = $1;',
        [effectiveUserId],
      );
      return (result.rows[0]?.total as number | undefined) ?? 0;
    }
    const result = await this.pool.query('SELECT count(*)::int AS total FROM bookings;');
    return (result.rows[0]?.total as number | undefined) ?? 0;
  }

  async transaction<T>(work: (executor: QueryExecutor) => Promise<T>): Promise<T> {
    const client: PoolClient = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /** Maps a constraint violation on the `bookings` table to its domain error. */
  private mapConstraintViolation(error: unknown): Error {
    if (typeof error === 'object' && error !== null && 'code' in error) {
      const code = (error as { code?: unknown }).code;
      if (code === '23P01') {
        return new BookingOverlapError();
      }
      if (code === '23505') {
        return new IdempotencyKeyConflictError();
      }
    }
    return error instanceof Error ? error : new Error(String(error));
  }
}
