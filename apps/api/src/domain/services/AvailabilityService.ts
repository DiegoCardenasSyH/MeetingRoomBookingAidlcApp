import {
  SchedulingKernelV1,
  type Conflict,
  type RoomAvailability,
  type TimeSlot,
} from '@mrbooking/scheduling';
import type { Logger } from 'pino';
import type { RoomServiceV1 } from '../contracts/RoomServiceV1.js';
import type { Room } from '../entities/Room.js';
import {
  BookingOutsideHoursError,
  BookingValidationError,
  UpstreamTimeoutError,
} from '../errors/BookingErrors.js';
import type { ConfigService } from './ConfigService.js';
import { inHoursPortions, isMinutePrecision, type TimePortion } from './businessHoursPortion.js';
import { withTimeout } from './timeout.js';

/** One availability answer per room, enriched with the room details (BR3.1). */
export interface AvailabilityResult {
  readonly roomId: string;
  readonly available: boolean;
  readonly room: Room;
  readonly conflictingBooking?: Conflict;
  readonly alternatives?: readonly TimeSlot[];
}

/** Performance design Q3: bounded fan-out concurrency over the room list. */
export const AVAILABILITY_CONCURRENCY = 10;

/** Reliability design REL-u4.3: the aggregate fan-out budget (2 s). */
export const AVAILABILITY_BUDGET_MS = 2_000;

/**
 * AvailabilityService — AvailabilityComponent domain logic (US3.1, US3.2).
 *
 * Flow (Workflow 3): validate the range (BR3.2: a wholly-outside or
 * wholly-on-holiday range is a 400; a straddling range is answered for its
 * in-hours portion) → active rooms from `RoomServiceV1.getRooms` → per-room
 * `getBookings` fan-out in parallel with bounded concurrency 10 under one 2 s
 * aggregate deadline (performance design Q3; a fan-out that exceeds the
 * budget fails the whole request as a 503-class upstream timeout — answers
 * are never fabricated from partial results) →
 * `SchedulingKernelV1.computeAvailability` per room and portion, merged into
 * one answer per room with the room details attached (BR3.1).
 */
export class AvailabilityService {
  constructor(
    private readonly deps: {
      roomService: RoomServiceV1;
      configService: ConfigService;
      logger: Logger;
      /** Aggregate fan-out budget in ms (Q3); default 2 000. */
      fanoutTimeoutMs?: number;
      /** Maximum parallel `getBookings` calls (Q3); default 10. */
      concurrency?: number;
      /** Injected clock for the past-portion clamp (testability). */
      now?: () => Date;
    },
  ) {}

  async getAvailability(input: { startTime: Date; endTime: Date }): Promise<AvailabilityResult[]> {
    const { startTime, endTime } = input;
    if (
      !(startTime instanceof Date) ||
      !(endTime instanceof Date) ||
      Number.isNaN(startTime.getTime()) ||
      Number.isNaN(endTime.getTime()) ||
      endTime.getTime() <= startTime.getTime()
    ) {
      throw new BookingValidationError('invalid-range', 'Invalid availability range');
    }
    if (!isMinutePrecision(startTime) || !isMinutePrecision(endTime)) {
      throw new BookingValidationError(
        'invalid-range',
        'Availability times must use minute precision',
      );
    }

    // BR3.2: reduce to the in-hours portion; wholly outside → 400.
    const config = await this.deps.configService.getBusinessHours();
    const holidayDates = new Set((await this.deps.configService.getHolidays()).map((h) => h.date));
    const portions = inHoursPortions(startTime, endTime, config, [...holidayDates].map((date) => ({ date, name: '' })));
    if (portions.length === 0) {
      throw new BookingOutsideHoursError();
    }

    const budgetMs = this.deps.fanoutTimeoutMs ?? AVAILABILITY_BUDGET_MS;
    const startedAt = Date.now();

    try {
      return await withTimeout(this.computeAll(portions, config), budgetMs);
    } catch (error) {
      if (error instanceof UpstreamTimeoutError) {
        this.deps.logger.warn(
          { duration_ms: Date.now() - startedAt, budget_ms: budgetMs },
          'Availability fan-out exceeded the aggregate budget; failing without a partial answer',
        );
      }
      throw error;
    }
  }

  /** Rooms + per-room bookings under the single aggregate deadline (Q3). */
  private async computeAll(
    portions: TimePortion[],
    config: { days: readonly string[]; startTime: string; endTime: string; timezone: string },
  ): Promise<AvailabilityResult[]> {
    const rooms = await this.deps.roomService.getRooms();
    const activeRooms = rooms.filter((room) => room.status === 'active');
    if (activeRooms.length === 0) {
      return [];
    }

    // Fan-out: parallel calls, bounded concurrency (Q3), one aggregate budget.
    const bookingsByRoom = await this.fanOutBookings(activeRooms, portions);

    const nowMinute = Math.floor((this.deps.now ?? (() => new Date()))().getTime() / 60_000) * 60_000;
    // Portions that already ended contribute no constraint; past portions are
    // clamped to now (availability looks forward).
    const effectivePortions = portions
      .map((portion) => ({
        start: portion.start.getTime() < nowMinute ? new Date(nowMinute) : portion.start,
        end: portion.end,
      }))
      .filter((portion) => portion.end.getTime() > portion.start.getTime());

    const results: AvailabilityResult[] = [];
    for (const room of activeRooms) {
      const bookings = bookingsByRoom.get(room.roomId) ?? [];
      const merged = this.mergeRoomAnswers(room, effectivePortions, bookings, config);
      results.push(merged);
    }
    return results;
  }

  /** Bounded-concurrency, aggregate-budgeted `getBookings` fan-out (Q3). */
  private async fanOutBookings(
    rooms: readonly Room[],
    portions: TimePortion[],
  ): Promise<Map<string, RoomServiceV1Booking[]>> {
    const concurrency = this.deps.concurrency ?? AVAILABILITY_CONCURRENCY;
    const result = new Map<string, RoomServiceV1Booking[]>();
    const start = portions[0]!.start;
    const end = portions[portions.length - 1]!.end;

    for (let offset = 0; offset < rooms.length; offset += concurrency) {
      const batch = rooms.slice(offset, offset + concurrency);
      const answers = await Promise.all(
        batch.map(async (room) => {
          // Contract 2: one call per room over the whole requested span.
          const bookings = await this.deps.roomService.getBookings(room.roomId, start, end);
          return [room.roomId, bookings] as const;
        }),
      );
      for (const [roomId, bookings] of answers) {
        result.set(roomId, bookings);
      }
    }
    return result;
  }

  /** Merges per-portion kernel answers into one answer per room (BR3.1). */
  private mergeRoomAnswers(
    room: Room,
    portions: { start: Date; end: Date }[],
    bookings: RoomServiceV1Booking[],
    config: { days: readonly string[]; startTime: string; endTime: string; timezone: string },
  ): AvailabilityResult {
    let available = true;
    let conflictingBooking: Conflict | undefined;
    let alternatives: readonly TimeSlot[] | undefined;

    for (const portion of portions) {
      const answer = SchedulingKernelV1.computeAvailability(
        [room.roomId],
        portion.start,
        portion.end,
        bookings,
        config,
      );
      if (!answer.ok) {
        // A clamped in-hours portion is inside the window by construction;
        // a kernel rejection here is a caller-input problem → 400 class.
        throw new BookingValidationError('invalid-range', 'Invalid availability range');
      }
      const roomAnswer: RoomAvailability = answer.value[0] as RoomAvailability;
      if (!roomAnswer.available) {
        available = false;
        conflictingBooking = conflictingBooking ?? roomAnswer.conflictingBooking;
        alternatives = alternatives ?? roomAnswer.alternatives;
      }
    }

    return {
      roomId: room.roomId,
      available,
      room,
      ...(conflictingBooking !== undefined ? { conflictingBooking } : {}),
      ...(alternatives !== undefined ? { alternatives } : {}),
    };
  }
}

/** The Contract 2 booking view (structurally the kernel Booking shape). */
type RoomServiceV1Booking = {
  bookingId: string;
  roomId: string;
  userId: string;
  startTime: Date;
  endTime: Date;
  status: 'confirmed' | 'cancelled';
};
