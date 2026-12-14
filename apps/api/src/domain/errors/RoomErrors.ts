/**
 * Domain error taxonomy for the RoomUnit (rules.md violation behaviours,
 * NFR2.12). Transport-agnostic: the HTTP adapter maps them to RFC 7807
 * ProblemDetails. Details carry the client-meaningful payload required by the
 * acceptance criteria (AC2.3.2 validation errors, AC2.3.3 duplicate name,
 * AC2.5.2 blocking bookings) without exposing internals.
 */

import type { Room } from '../entities/Room.js';

/** A write body failed BR2.7 field validation (name ≤100, location ≤200, capacity 1–1000). */
export class RoomValidationError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(`Room validation failed: ${issues.join('; ')}`);
    this.name = 'RoomValidationError';
    this.issues = issues;
  }
}

/** The room name collides with another active room's normalized name (BR2.3/BR2.6). */
export class RoomNameConflictError extends Error {
  readonly name_: string;

  constructor(name: string) {
    super(`A room named '${name}' already exists among active rooms`);
    this.name = 'RoomNameConflictError';
    this.name_ = name;
  }
}

/** One booking that blocks a deactivation (AC2.5.2: IDs and time ranges). */
export interface BlockingBooking {
  readonly bookingId: string;
  readonly startTime: Date;
  readonly endTime: Date;
}

/** Deactivation refused: at least one booking on the room has not ended yet (BR2.4, Q3). */
export class RoomDeactivationBlockedError extends Error {
  readonly blockingBookings: readonly BlockingBooking[];

  constructor(blockingBookings: readonly BlockingBooking[]) {
    super('Room has bookings that have not ended yet');
    this.name = 'RoomDeactivationBlockedError';
    this.blockingBookings = blockingBookings;
  }
}

/** Unknown room id — or a deactivated room on a read path (BR2.8, BR2.5, Q2). */
export class RoomNotFoundError extends Error {
  constructor(message = 'Room not found') {
    super(message);
    this.name = 'RoomNotFoundError';
  }
}

/** Discriminator guard for the HTTP error mapper. */
export function isRoomError(
  error: unknown,
): error is
  | RoomValidationError
  | RoomNameConflictError
  | RoomDeactivationBlockedError
  | RoomNotFoundError {
  return (
    error instanceof RoomValidationError ||
    error instanceof RoomNameConflictError ||
    error instanceof RoomDeactivationBlockedError ||
    error instanceof RoomNotFoundError
  );
}

/** Re-exported so error mappers can type against the entity without another import. */
export type { Room };
