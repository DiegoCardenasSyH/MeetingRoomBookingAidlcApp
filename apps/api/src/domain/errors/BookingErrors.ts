/**
 * Booking-domain errors — u4-booking (BookingUnit).
 *
 * Every error carries the HTTP status its RFC 7807 mapping uses
 * (functional-spec error table); the route layer maps them to ProblemDetails
 * bodies. No stack traces or driver details ever reach clients (NFR2.5).
 */

/** A 400-class validation failure (invalid range, out of hours, bad config value). */
export class BookingValidationError extends Error {
  readonly statusCode = 400;
  /** RFC 7807 problem `type` suffix, e.g. `outside-hours`, `invalid-range`. */
  readonly problemType: string;

  constructor(problemType: string, message: string) {
    super(message);
    this.name = 'BookingValidationError';
    this.problemType = problemType;
  }
}

/** Wholly-out-of-business-hours or wholly-on-holiday range (BR1.2, BR3.2). */
export class BookingOutsideHoursError extends BookingValidationError {
  constructor(message = 'The requested time range is outside business hours') {
    super('outside-hours', message);
    this.name = 'BookingOutsideHoursError';
  }
}

/** Unknown booking or room (BR5.2, Workflow 1 step 2). */
export class BookingNotFoundError extends Error {
  readonly statusCode = 404;

  constructor(message = 'Resource not found') {
    super(message);
    this.name = 'BookingNotFoundError';
  }
}

/** The requester is neither the owner nor an admin (BR2.1, BR5.1, BR5.2). */
export class BookingForbiddenError extends Error {
  readonly statusCode = 403;

  constructor(message = 'Forbidden') {
    super(message);
    this.name = 'BookingForbiddenError';
  }
}

/** Overlap with a confirmed booking for the same room (BR1.3). */
export class BookingOverlapError extends Error {
  readonly statusCode = 409;
  /** The first conflicting booking, when known from the logic check (BR3.3). */
  readonly conflict:
    | {
        readonly bookingId: string;
        readonly roomId: string;
        readonly startTime: Date;
        readonly endTime: Date;
      }
    | undefined;
  /** Up to 3 nearest free same-room slots suggested with the 409 (BR3.3). */
  readonly suggestions: readonly { readonly start: Date; readonly end: Date }[] | undefined;

  constructor(
    message = 'The room is already booked for the requested time',
    conflict?: BookingOverlapError['conflict'],
    suggestions?: BookingOverlapError['suggestions'],
  ) {
    super(message);
    this.name = 'BookingOverlapError';
    this.conflict = conflict;
    this.suggestions = suggestions;
  }
}

/** A cancelled meeting's owner may no longer cancel it (BR2.1). */
export class BookingAlreadyStartedError extends Error {
  readonly statusCode = 409;

  constructor(message = 'A meeting that has already started cannot be cancelled') {
    super(message);
    this.name = 'BookingAlreadyStartedError';
  }
}

/** Idempotency key reused with a different payload (BR1.5). */
export class IdempotencyKeyConflictError extends Error {
  readonly statusCode = 409;

  constructor(message = 'Idempotency key was already used with a different payload') {
    super(message);
    this.name = 'IdempotencyKeyConflictError';
  }
}

/** A downstream collaborator call exceeded its budget (REL-u4.3, REL-u4.5) — 503-class. */
export class UpstreamTimeoutError extends Error {
  readonly statusCode = 503;

  constructor(message = 'Upstream service did not respond in time') {
    super(message);
    this.name = 'UpstreamTimeoutError';
  }
}

/** Invalid configuration written through the admin endpoints (BR4.2). */
export class ConfigValidationError extends BookingValidationError {
  constructor(message: string) {
    super('invalid-config', message);
    this.name = 'ConfigValidationError';
  }
}
