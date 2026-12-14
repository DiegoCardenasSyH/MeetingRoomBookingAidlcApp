import type { QueryExecutor } from './RoomRepository.js';
import type { Booking } from '../entities/Booking.js';

/**
 * Data access for the `bookings` table (u4-booking owner). All SQL is
 * parameterized (NFR2.6); no string concatenation anywhere. Write-path
 * methods accept an optional {@link QueryExecutor} so the booking write and
 * the same-transaction audit event (BR4.1, Contract 4) share one transaction;
 * when omitted, the shared pool is used (D-1).
 */

/** Fields accepted when creating a booking; `status` starts as `confirmed`. */
export interface NewBooking {
  readonly roomId: string;
  readonly userId: string;
  readonly startTime: Date;
  readonly endTime: Date;
  readonly idempotencyKey: string;
}

/** Listing scope and pagination (BR5.1): `userId` scopes to one owner; `null` lists all. */
export interface BookingListParams {
  /** Owner scope; `null`/`undefined` lists all bookings (admin path). */
  readonly userId?: string | null;
  /** Optional narrowing filter, admin only (an employee filter is rejected upstream). */
  readonly filterUserId?: string | null;
  readonly page: number;
  /** Hard-clamped to 100 by the repository (BR5.1, SC-u4.2). */
  readonly pageSize: number;
}

/** One page of bookings plus the total count for the same scope (BR5.1). */
export interface BookingPage {
  readonly bookings: readonly Booking[];
  readonly total: number;
}

/**
 * Booking repository (FR3.x persistence, BR1.3, BR1.5, BR2.3, BR2.4, BR5.1).
 *
 * Constraint violations are mapped to domain errors by the implementation:
 * the `bookings` exclusion constraint (BR1.3) surfaces as
 * `BookingOverlapError`, the unique `idempotency_key` index (BR1.5) as
 * `IdempotencyKeyConflictError`.
 */
export interface BookingRepository {
  /** Booking by id, any status; `null` for an unknown id. */
  findById(bookingId: string, executor?: QueryExecutor): Promise<Booking | null>;

  /** Booking holding the given idempotency key; `null` when unused (BR1.5). */
  findByIdempotencyKey(idempotencyKey: string, executor?: QueryExecutor): Promise<Booking | null>;

  /**
   * Inserts a confirmed booking. Concurrent overlap races surface the
   * exclusion constraint as `BookingOverlapError`; a duplicate idempotency
   * key surfaces as `IdempotencyKeyConflictError` (BR1.3, BR1.5).
   */
  insertBooking(booking: NewBooking, executor?: QueryExecutor): Promise<Booking>;

  /**
   * Cancels the booking: sets `status = 'cancelled'` and stores `reason` only
   * if no reason was recorded before (immutable afterwards, BR2.4). Returns
   * the updated booking; `null` when the id is unknown.
   */
  cancelBooking(
    bookingId: string,
    reason: string | undefined,
    executor?: QueryExecutor,
  ): Promise<Booking | null>;

  /** One page of bookings for the given scope, newest first (BR5.1). */
  listBookings(params: BookingListParams, executor?: QueryExecutor): Promise<BookingPage>;

  /** Total bookings matching the given scope (BR5.1 pagination envelope). */
  countBookings(params: Omit<BookingListParams, 'page' | 'pageSize'>): Promise<number>;

  /**
   * Runs `work` inside one database transaction (BEGIN/COMMIT, ROLLBACK on
   * throw) so the booking write and the audit event commit together (BR4.1).
   */
  transaction<T>(work: (executor: QueryExecutor) => Promise<T>): Promise<T>;
}

/** Maps a `bookings` row to the Booking entity. */
export function mapBookingEntityRow(row: Record<string, unknown>): Booking {
  return {
    bookingId: row['booking_id'] as string,
    roomId: row['room_id'] as string,
    userId: row['user_id'] as string,
    startTime: new Date(row['start_time'] as string),
    endTime: new Date(row['end_time'] as string),
    status: row['status'] as Booking['status'],
    idempotencyKey: row['idempotency_key'] as string,
    cancellationReason: (row['cancellation_reason'] as string | null) ?? null,
    createdAt: new Date(row['created_at'] as string),
  };
}
