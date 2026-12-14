/**
 * RoomServiceV1 — Contract 2 (RoomUnit → BookingUnit, Room Queries).
 *
 * Owned by RoomUnit (u2-room); consumed by BookingUnit / AvailabilityComponent
 * (u4-booking) as a synchronous in-process call. Interface versions live in
 * code: breaking changes introduce `RoomServiceV2` and deprecate this one
 * over two releases (contract-summary.md, Contract 2).
 *
 * Contract rules:
 * - `getRooms()` returns only active rooms (BR2.5) and never fails — an empty
 *   catalog is an empty array, not an error (NFR3.5).
 * - `getBookings(roomId, start, end)` returns confirmed bookings overlapping
 *   the range with end-exclusive semantics (BR2.9, FR3.6), read directly from
 *   the shared `bookings` table (Q6). An unknown roomId or a range with no
 *   matches yields an empty array (Contract 2 error behaviour, NFR3.3.2);
 *   database errors propagate to the caller.
 */

import type { Room } from '../entities/Room.js';

/** A booking on a room, as read from the shared `bookings` table (Q6). BookingUnit owns the entity; this is the read-only view. */
export interface Booking {
  readonly bookingId: string;
  readonly roomId: string;
  readonly userId: string;
  readonly startTime: Date;
  readonly endTime: Date;
  readonly status: 'confirmed' | 'cancelled';
}

/** The versioned room-query interface consumed by other units. */
export interface RoomServiceV1 {
  /** All active rooms (BR2.5); empty array when the catalog is empty — never throws for empty (NFR3.5). */
  getRooms(): Promise<Room[]>;

  /**
   * Confirmed bookings on `roomId` overlapping `[start, end)` —
   * `end_time > start AND start_time < end` (end-exclusive, FR3.6).
   * Empty array for an unknown roomId or no matches; database errors propagate.
   */
  getBookings(roomId: string, start: Date, end: Date): Promise<Booking[]>;
}
