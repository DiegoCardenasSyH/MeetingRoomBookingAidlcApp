/**
 * Booking entity — u4-booking (BookingUnit) (entities.md, ENT-Booking).
 *
 * A room reservation made by an authenticated user for a half-open time range
 * [start, end) in UTC, at minute precision. Created idempotently via a
 * client-supplied idempotency key; cancelled (never deleted) by its owner
 * before start or by an admin anytime.
 */

/** Lifecycle status of a booking. `cancelled` is terminal (functional-spec state machine). */
export type BookingStatus = 'confirmed' | 'cancelled';

/** A room reservation (entities.md source of truth). */
export interface Booking {
  /** System-generated unique identifier (UUID v4); immutable. */
  readonly bookingId: string;
  /** Reference to Room.room_id (owned by RoomUnit); referenced by ID only. */
  readonly roomId: string;
  /** Reference to User.employee_id (owned by AuthUnit); referenced by ID only. */
  readonly userId: string;
  /** UTC instant, minute precision (no seconds/millis); range start. */
  readonly startTime: Date;
  /** UTC instant, minute precision; exclusive range end; always > startTime. */
  readonly endTime: Date;
  /** `confirmed` on creation; `cancelled` after a successful cancellation. */
  readonly status: BookingStatus;
  /** Client-supplied idempotency key (UUID); unique for the life of the system (BR1.5). */
  readonly idempotencyKey: string;
  /** Set once at cancellation (≤500 chars), immutable afterwards (BR2.4). */
  readonly cancellationReason: string | null;
  /** Database-generated creation timestamp (UTC). */
  readonly createdAt: Date;
}

/** Field limit fixed by BR2.4 / entities.md. */
export const CANCELLATION_REASON_MAX_LENGTH = 500;
