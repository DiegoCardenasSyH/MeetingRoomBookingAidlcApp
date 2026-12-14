import type { Logger } from 'pino';
import {
  SchedulingKernelV1,
  type Conflict,
  type TimeSlot,
} from '@mrbooking/scheduling';
import type { BookingRepository } from '../repositories/BookingRepository.js';
import type { QueryExecutor } from '../repositories/RoomRepository.js';
import type { Booking } from '../entities/Booking.js';
import type { RoomServiceV1 } from '../contracts/RoomServiceV1.js';
import type { AuditServiceV1 } from '../../audit/audit.service.js';
import {
  BookingAlreadyStartedError,
  BookingForbiddenError,
  BookingNotFoundError,
  BookingOutsideHoursError,
  BookingValidationError,
  IdempotencyKeyConflictError,
  BookingOverlapError,
} from '../errors/BookingErrors.js';
import type { ConfigService } from './ConfigService.js';
import { inHoursPortions, isMinutePrecision, type TimePortion } from './businessHoursPortion.js';
import { logBookingEvent, withTimeout } from './timeout.js';

/** Identity of the authenticated caller, taken from the validated JWT (BR1.1). */
export interface BookingRequester {
  readonly userId: string;
  readonly role: 'employee' | 'admin';
}

/** Input of {@link BookingService.createBooking} — boundary-validated upstream. */
export interface CreateBookingInput {
  readonly requester: BookingRequester;
  readonly idempotencyKey: string;
  readonly roomId: string;
  readonly startTime: Date;
  readonly endTime: Date;
}

export type CreateBookingOutcome =
  | { readonly outcome: 'created'; readonly booking: Booking }
  | { readonly outcome: 'replayed'; readonly booking: Booking };

/** Input of {@link BookingService.cancelBooking}. */
export interface CancelBookingInput {
  readonly requester: BookingRequester;
  readonly bookingId: string;
  /** Optional immutable cancellation reason (BR2.4), ≤500 chars (boundary-checked). */
  readonly reason?: string;
}

export type CancelBookingOutcome =
  | { readonly outcome: 'cancelled'; readonly booking: Booking }
  | { readonly outcome: 'already-cancelled'; readonly booking: Booking };

/** Listing request (BR5.1): employees are owner-scoped, admins may filter. */
export interface ListBookingsInput {
  readonly requester: BookingRequester;
  readonly userId?: string | null;
  readonly page?: number;
  readonly pageSize?: number;
}

/** Reliability design REL-u4.3: the RoomServiceV1 call budget. */
export const ROOM_CALL_TIMEOUT_MS = 2_000;

/** BR5.1 / SC-u4.2 pagination clamp. */
export const BOOKING_MAX_PAGE_SIZE = 100;
export const BOOKING_DEFAULT_PAGE_SIZE = 20;

/**
 * BookingService — BookingComponent domain logic (US4.1–US4.5, US5.1–US5.2).
 *
 * Create flow (Workflow 1): boundary-validated inputs → idempotency check
 * (same payload replays the original booking with HTTP 200; a different
 * payload for the same key is a 409, BR1.5) → room-active check (404) →
 * business-hours validation via `SchedulingKernelV1.validateBusinessHours`
 * with the cached config (BR1.2; a wholly-outside or holiday range is a 400,
 * a straddling range proceeds on its in-hours portion) →
 * `RoomServiceV1.getBookings` raced against the 2 s budget →
 * `SchedulingKernelV1.checkOverlap` → one DB transaction inserting the
 * booking and writing the audit event (Contract 4, BR4.1 — an audit failure
 * rolls the booking back). The 409 conflict path carries the conflicting
 * booking and up to 3 nearest free same-room slots (BR3.3).
 *
 * Cancel flow (Workflow 2): owner before start / admin anytime (BR2.1,
 * BR2.2), already-cancelled is an idempotent no-op (200), the reason is
 * stored immutably and forwarded to the audit event (BR2.4), and the audit
 * write shares the cancellation transaction (BR4.1).
 */
export class BookingService {
  constructor(
    private readonly deps: {
      bookingRepository: BookingRepository;
      configService: ConfigService;
      roomService: RoomServiceV1;
      /**
       * Binds the audit service to the caller's transaction client so the
       * audit INSERT commits (or rolls back) with the booking write
       * (Contract 4, BR4.1).
       */
      auditFor: (conn: QueryExecutor) => AuditServiceV1;
      logger: Logger;
      /** RoomServiceV1 call budget in ms (REL-u4.3); default 2 000. */
      roomCallTimeoutMs?: number;
      /** Injected clock for the owner-cancel window (BR2.1, testability). */
      now?: () => Date;
    },
  ) {}

  async createBooking(input: CreateBookingInput): Promise<CreateBookingOutcome> {
    this.validateRange(input.startTime, input.endTime);
    if (input.idempotencyKey.trim().length === 0) {
      throw new BookingValidationError('invalid-range', 'Idempotency key is required');
    }

    // Workflow 1 step 2: the room must exist and be active (BR2.5 view).
    const rooms = await this.deps.roomService.getRooms();
    if (!rooms.some((room) => room.roomId === input.roomId)) {
      throw new BookingNotFoundError('Room not found');
    }

    // Workflow 1 step 3: idempotency (BR1.5).
    const existing = await this.deps.bookingRepository.findByIdempotencyKey(
      input.idempotencyKey,
    );
    if (existing) {
      const samePayload =
        existing.roomId === input.roomId &&
        existing.startTime.getTime() === input.startTime.getTime() &&
        existing.endTime.getTime() === input.endTime.getTime();
      if (samePayload) {
        return { outcome: 'replayed', booking: existing };
      }
      throw new IdempotencyKeyConflictError();
    }

    // Workflow 1 steps 4–5: business hours (BR1.2) with the cached config.
    const config = await this.kernelBusinessHours();
    const holidayDates = new Set((await this.deps.configService.getHolidays()).map((h) => h.date));
    const portions = this.resolvePortions(input.startTime, input.endTime, config, holidayDates);

    // Workflow 1 step 6: overlap check on the in-hours portion(s) (BR1.3).
    const bookings = await this.getRoomBookings(input.roomId, input.startTime, input.endTime);
    for (const portion of portions) {
      const overlap = SchedulingKernelV1.checkOverlap(
        input.roomId,
        portion.start,
        portion.end,
        bookings,
      );
      if (!overlap.ok) {
        throw new BookingValidationError('invalid-range', 'Invalid booking range');
      }
      if (overlap.value !== null) {
        throw this.conflictError(overlap.value, portion, config, bookings, input.roomId);
      }
    }

    // Workflow 1 step 7: one transaction — booking insert + audit (BR4.1).
    const booking = await this.deps.bookingRepository.transaction(async (tx) => {
      const inserted = await this.deps.bookingRepository.insertBooking(
        {
          roomId: input.roomId,
          userId: input.requester.userId,
          startTime: input.startTime,
          endTime: input.endTime,
          idempotencyKey: input.idempotencyKey,
        },
        tx,
      );
      await this.deps.auditFor(tx).logEvent({
        eventType: 'BookingCreated',
        bookingId: inserted.bookingId,
        roomId: inserted.roomId,
        userId: inserted.userId,
        startTime: inserted.startTime,
        endTime: inserted.endTime,
        idempotencyKey: inserted.idempotencyKey,
      });
      return inserted;
    });

    logBookingEvent(this.deps.logger, {
      bookingId: booking.bookingId,
      userId: booking.userId,
      roomId: booking.roomId,
      action: 'create',
      outcome: 'created',
    });
    return { outcome: 'created', booking };
  }

  async cancelBooking(input: CancelBookingInput): Promise<CancelBookingOutcome> {
    const booking = await this.deps.bookingRepository.findById(input.bookingId);
    if (!booking) {
      throw new BookingNotFoundError('Booking not found');
    }

    // Workflow 2 step 4: already-cancelled is an idempotent no-op (200).
    if (booking.status === 'cancelled') {
      return { outcome: 'already-cancelled', booking };
    }

    // Workflow 2 step 3: owner or admin (BR2.1, BR2.2).
    const isOwner = booking.userId === input.requester.userId;
    if (!isOwner && input.requester.role !== 'admin') {
      throw new BookingForbiddenError();
    }

    // BR2.1 / BR2.2: the owner may cancel only before the start; an admin anytime.
    if (input.requester.role !== 'admin') {
      const now = (this.deps.now ?? (() => new Date()))();
      if (now.getTime() >= booking.startTime.getTime()) {
        throw new BookingAlreadyStartedError();
      }
    }

    // Workflow 2 step 5: one transaction — cancel + audit (BR4.1, BR2.4).
    const cancelled = await this.deps.bookingRepository.transaction(async (tx) => {
      const updated = await this.deps.bookingRepository.cancelBooking(
        input.bookingId,
        input.reason,
        tx,
      );
      if (!updated) {
        throw new BookingNotFoundError('Booking not found');
      }
      await this.deps.auditFor(tx).logEvent({
        eventType: 'BookingCancelled',
        bookingId: updated.bookingId,
        roomId: updated.roomId,
        userId: updated.userId,
        startTime: updated.startTime,
        endTime: updated.endTime,
        cancelledBy: input.requester.userId,
        ...(input.reason !== undefined ? { reason: input.reason } : {}),
      });
      return updated;
    });

    logBookingEvent(this.deps.logger, {
      bookingId: cancelled.bookingId,
      userId: cancelled.userId,
      roomId: cancelled.roomId,
      action: 'cancel',
      outcome: 'cancelled',
      reasonPresent: input.reason !== undefined,
    });
    return { outcome: 'cancelled', booking: cancelled };
  }

  /** Owner-scoped listing for employees, all/filtered for admins (BR5.1), clamped pagination. */
  async listBookings(input: ListBookingsInput) {
    const page = Math.max(Math.trunc(input.page ?? 1), 1);
    const pageSize = Math.min(
      Math.max(Math.trunc(input.pageSize ?? BOOKING_DEFAULT_PAGE_SIZE), 1),
      BOOKING_MAX_PAGE_SIZE,
    );
    if (input.requester.role === 'admin') {
      return this.deps.bookingRepository.listBookings({
        userId: null,
        filterUserId: input.userId ?? null,
        page,
        pageSize,
      });
    }
    if (input.userId !== undefined && input.userId !== null && input.userId !== input.requester.userId) {
      throw new BookingForbiddenError();
    }
    return this.deps.bookingRepository.listBookings({
      userId: input.requester.userId,
      filterUserId: null,
      page,
      pageSize,
    });
  }

  /** Booking detail — owner or admin only (BR5.2). */
  async getBooking(input: { requester: BookingRequester; bookingId: string }): Promise<Booking> {
    const booking = await this.deps.bookingRepository.findById(input.bookingId);
    if (!booking) {
      throw new BookingNotFoundError('Booking not found');
    }
    if (input.requester.role !== 'admin' && booking.userId !== input.requester.userId) {
      throw new BookingForbiddenError();
    }
    return booking;
  }

  private validateRange(startTime: Date, endTime: Date): void {
    if (
      !(startTime instanceof Date) ||
      !(endTime instanceof Date) ||
      Number.isNaN(startTime.getTime()) ||
      Number.isNaN(endTime.getTime())
    ) {
      throw new BookingValidationError('invalid-range', 'Invalid booking range');
    }
    if (endTime.getTime() <= startTime.getTime()) {
      throw new BookingValidationError('invalid-range', 'End time must be after start time');
    }
    if (!isMinutePrecision(startTime) || !isMinutePrecision(endTime)) {
      throw new BookingValidationError(
        'invalid-range',
        'Booking times must use minute precision',
      );
    }
  }

  /** The kernel-shaped business-hours config from the cached config read (BR1.2). */
  private async kernelBusinessHours() {
    const config = await this.deps.configService.getBusinessHours();
    return {
      days: config.days,
      startTime: config.startTime,
      endTime: config.endTime,
      timezone: config.timezone,
    };
  }

  /**
   * Validates the range against the kernel first (BR1.2); a wholly-outside
   * (or holiday) range is a 400, a straddling range proceeds on its in-hours
   * portion. `PAST_START` from the kernel maps to a 400 as well.
   */
  private resolvePortions(
    startTime: Date,
    endTime: Date,
    config: {
      days: readonly string[];
      startTime: string;
      endTime: string;
      timezone: string;
    },
    holidayDates: Set<string>,
  ): TimePortion[] {
    const validation = SchedulingKernelV1.validateBusinessHours(startTime, endTime, config);
    if (validation.ok) {
      return [{ start: startTime, end: endTime }];
    }
    switch (validation.error.reason) {
      case 'OUTSIDE_HOURS': {
        const holidays = [...holidayDates].map((date) => ({ date, name: '' }));
        const portions = inHoursPortions(startTime, endTime, config, holidays);
        if (portions.length === 0) {
          throw new BookingOutsideHoursError();
        }
        return portions;
      }
      case 'PAST_START':
        throw new BookingValidationError('invalid-range', 'The booking start is in the past');
      default:
        throw new BookingValidationError('invalid-range', 'Invalid booking range');
    }
  }

  /** `RoomServiceV1.getBookings` raced against the 2 s budget (REL-u4.3). */
  private async getRoomBookings(roomId: string, start: Date, end: Date) {
    return withTimeout(
      this.deps.roomService.getBookings(roomId, start, end),
      this.deps.roomCallTimeoutMs ?? ROOM_CALL_TIMEOUT_MS,
    );
  }

  /** Builds the BR3.3 conflict payload: conflicting booking + ≤3 same-room suggestions. */
  private conflictError(
    conflict: Conflict,
    portion: TimePortion,
    config: { days: readonly string[]; startTime: string; endTime: string; timezone: string },
    bookings: readonly {
      bookingId: string;
      roomId: string;
      userId: string;
      startTime: Date;
      endTime: Date;
      status: 'confirmed' | 'cancelled';
    }[],
    roomId: string,
  ): BookingOverlapError {
    let suggestions: TimeSlot[] = [];
    const availability = SchedulingKernelV1.computeAvailability(
      [roomId],
      portion.start,
      portion.end,
      bookings,
      config,
    );
    if (availability.ok) {
      suggestions = [...(availability.value[0]?.alternatives ?? [])];
    }
    return new BookingOverlapError(
      'The room is already booked for the requested time',
      conflict,
      suggestions,
    );
  }
}
