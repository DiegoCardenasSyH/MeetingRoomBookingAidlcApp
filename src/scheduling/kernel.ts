/**
 * SchedulingKernel (u3-scheduling, SchedulingUnit) — pure scheduling logic.
 *
 * Single module per NFR-design answered Q1; public surface `SchedulingKernelV1`
 * per Contract 3 plus the exported `filterBookingsForWindow` helper (answered Q5).
 * Every public function returns the generic `Result<T, KernelError>` envelope
 * (answered Q2) and validates its parameters before any computation
 * (security-design SD1) — malformed input is never a thrown exception.
 *
 * Pure (BR3.8, TS6): no I/O, no side effects, no module-level mutable state;
 * all data is passed as parameters. Zero runtime dependencies (TS2).
 */

import {
  type Booking,
  type BusinessHoursConfig,
  type Conflict,
  type KernelErrorReason,
  type RoomAvailability,
  type Result,
  type TimeSlot,
  type ValidationResult,
  err,
  isValidBusinessHoursConfig,
  ok
} from './types.js';

// ---------------------------------------------------------------------------
// Duration policy constants (BR3.10 — bounds are a kernel policy constant;
// the Contract 3 BusinessHoursConfig carries no duration fields).
// ---------------------------------------------------------------------------

const MIN_BOOKING_MINUTES = 1;
const MAX_BOOKING_MINUTES = 480; // 8 hours

/** Decade-spanning / overflow-prone ranges are rejected deterministically (security-design SD4). */
const MAX_RANGE_SPAN_MS = 10 * 366 * 24 * 60 * 60 * 1000; // 10 leap-inclusive years
/** Hard epoch guard: the ECMAScript Date range is ±8.64e15 ms from the epoch (SD4). */
const MAX_EPOCH_MS = 8.64e15;

const MS_PER_MINUTE = 60_000;

const WEEKDAY_NAMES: readonly string[] = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday'
];

// ---------------------------------------------------------------------------
// Internal validation helpers (security-design SD1) — not exported.
// ---------------------------------------------------------------------------

function isFiniteDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}

/** Minute-precision instant (BR3.4): floor an epoch-ms value to whole minutes. */
function minuteFloor(ms: number): number {
  return Math.floor(ms / MS_PER_MINUTE);
}

/**
 * Validate `start`/`end` boundary shape and basic range semantics shared by
 * the public functions. Returns the minute-precision instants on success or
 * a reason code on rejection.
 */
function validateRangeInputs(
  start: unknown,
  end: unknown
): { readonly ok: true; readonly startMin: number; readonly endMin: number } | { readonly ok: false; readonly reason: KernelErrorReason } {
  if (!isFiniteDate(start) || !isFiniteDate(end)) {
    return { ok: false, reason: 'MALFORMED_INPUT' };
  }
  const startMs = start.getTime();
  const endMs = end.getTime();
  if (Math.abs(startMs) > MAX_EPOCH_MS || Math.abs(endMs) > MAX_EPOCH_MS) {
    return { ok: false, reason: 'MALFORMED_INPUT' };
  }
  if (endMs <= startMs) {
    return { ok: false, reason: 'INVALID_RANGE' };
  }
  if (endMs - startMs > MAX_RANGE_SPAN_MS) {
    return { ok: false, reason: 'MALFORMED_INPUT' };
  }
  return { ok: true, startMin: minuteFloor(startMs), endMin: minuteFloor(endMs) };
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/** Validate one entry of an `existingBookings` array (SD1). */
function isValidBooking(value: unknown): value is Booking {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const booking = value as Partial<Booking>;
  return (
    isNonEmptyString(booking.bookingId) &&
    isNonEmptyString(booking.roomId) &&
    isFiniteDate(booking.startTime) &&
    isFiniteDate(booking.endTime) &&
    (booking.status === 'confirmed' || booking.status === 'cancelled')
  );
}

// ---------------------------------------------------------------------------
// IANA-timezone conversion via the platform Intl mapping (security-design SD5,
// answered NFR-design Q3): the BusinessHoursConfig window is converted to UTC
// per calendar day. Offsets are never applied to stored instants.
// ---------------------------------------------------------------------------

interface WallParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
}

function wallParts(epochMs: number, timezone: string): WallParts {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  });
  const parts: Record<string, number> = {};
  for (const part of formatter.formatToParts(epochMs)) {
    if (part.type !== 'literal') {
      parts[part.type] = Number(part.value);
    }
  }
  return {
    year: parts['year'] as number,
    month: parts['month'] as number,
    day: parts['day'] as number,
    hour: parts['hour'] as number,
    minute: parts['minute'] as number
  };
}

/** Interpret the wall-clock reading of `epochMs` in `timezone` as if it were UTC. */
function wallAsUtc(epochMs: number, timezone: string): number {
  const p = wallParts(epochMs, timezone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
}

/**
 * Convert a local wall-clock time (Y/M/D H:M) in `timezone` to its UTC epoch-ms
 * instant, iterating to convergence so DST offsets are resolved per calendar day.
 */
function localToEpochMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timezone: string
): number {
  const target = Date.UTC(year, month - 1, day, hour, minute);
  let guess = target;
  for (let i = 0; i < 3; i += 1) {
    const wall = wallAsUtc(guess, timezone);
    if (wall === target) {
      break;
    }
    guess += target - wall;
  }
  return guess;
}

function parseHHMM(value: string): { hour: number; minute: number } {
  const hour = Number(value.slice(0, 2));
  const minute = Number(value.slice(3, 5));
  return { hour, minute };
}

/** UTC instants of the config's business window on the local calendar day of `epochMs`. */
function windowForLocalDay(
  epochMs: number,
  config: BusinessHoursConfig
): { readonly startMs: number; readonly endMs: number; readonly dayKey: string } {
  const p = wallParts(epochMs, config.timezone);
  const open = parseHHMM(config.startTime);
  const close = parseHHMM(config.endTime);
  const dayKey = `${p.year}-${p.month}-${p.day}`;
  return {
    startMs: localToEpochMs(p.year, p.month, p.day, open.hour, open.minute, config.timezone),
    endMs: localToEpochMs(p.year, p.month, p.day, close.hour, close.minute, config.timezone),
    dayKey
  };
}

function weekdayName(year: number, month: number, day: number): string {
  return WEEKDAY_NAMES[new Date(Date.UTC(year, month - 1, day)).getUTCDay()] as string;
}

// ---------------------------------------------------------------------------
// validateBusinessHours (Contract 3, WF-3; BR3.1, BR3.2, BR3.9–BR3.12)
// ---------------------------------------------------------------------------

/**
 * Validate that a UTC time range is a valid, future, in-bounds range that falls
 * entirely within the configured business hours (Contract 3; WF-3).
 *
 * Checks, in order: parameter boundary validation (SD1) → range validity
 * (BR3.2) → past-start rejection (BR3.11) → duration bounds (BR3.10) →
 * business-hours window per calendar day in the config's IANA timezone,
 * with end-exclusive boundaries (BR3.1, BR3.12) and midnight-crossing
 * rejection (BR3.9).
 *
 * Malformed input returns `Result.err` — never a thrown exception (SD1, answered Q2).
 */
export function validateBusinessHours(
  start: Date,
  end: Date,
  config: BusinessHoursConfig
): Result<ValidationResult> {
  if (!isValidBusinessHoursConfig(config)) {
    return err('MALFORMED_INPUT');
  }
  const range = validateRangeInputs(start, end);
  if (!range.ok) {
    return err(range.reason);
  }
  const { startMin, endMin } = range;

  // BR3.11 — reject past bookings (relative to the evaluation instant).
  if (startMin * MS_PER_MINUTE < Date.now()) {
    return err('PAST_START');
  }

  // BR3.10 — enforce min/max booking duration at minute precision.
  const durationMinutes = endMin - startMin;
  if (durationMinutes < MIN_BOOKING_MINUTES || durationMinutes > MAX_BOOKING_MINUTES) {
    return err('DURATION_OUT_OF_BOUNDS');
  }

  const startWall = wallParts(startMin * MS_PER_MINUTE, config.timezone);
  const endWall = wallParts(endMin * MS_PER_MINUTE, config.timezone);

  // BR3.9 — no midnight-crossing / multi-day bookings.
  const startDayKey = `${startWall.year}-${startWall.month}-${startWall.day}`;
  const endDayKey = `${endWall.year}-${endWall.month}-${endWall.day}`;
  if (startDayKey !== endDayKey) {
    return err('OUTSIDE_HOURS');
  }

  if (!config.days.includes(weekdayName(startWall.year, startWall.month, startWall.day))) {
    return err('OUTSIDE_HOURS');
  }

  // BR3.1 / BR3.12 — the whole range must sit inside the day's window; the
  // window end is end-exclusive, so 17:59–18:00 is valid and 18:00–18:01 is not.
  const window = windowForLocalDay(startMin * MS_PER_MINUTE, config);
  if (startMin < minuteFloor(window.startMs) || endMin > minuteFloor(window.endMs)) {
    return err('OUTSIDE_HOURS');
  }

  return ok({ valid: true });
}

// ---------------------------------------------------------------------------
// checkOverlap (Contract 3, WF-1; BR3.3–BR3.5, FR3.5, FR3.6) and the
// caller-filtering helper (answered NFR-design Q5).
// ---------------------------------------------------------------------------

/** End-exclusive overlap test at minute precision (BR3.3, BR3.4). */
function overlapsInterval(
  startMin: number,
  endMin: number,
  bookingStartMin: number,
  bookingEndMin: number
): boolean {
  return startMin < bookingEndMin && bookingStartMin < endMin;
}

/**
 * Determine whether the proposed UTC range for `roomId` overlaps any existing
 * confirmed booking for that room (Contract 3, WF-1).
 *
 * Boundary validation first (SD1): non-`Date` times, non-string room ids and
 * malformed bookings return `Result.err(MALFORMED_INPUT)` — never a thrown
 * exception. Inverted/zero ranges return `INVALID_RANGE`; overflow-prone and
 * decade-spanning ranges are rejected deterministically as `MALFORMED_INPUT`
 * (SD4). Comparison is end-exclusive at minute precision on UTC instants
 * (BR3.3, BR3.4); the first conflicting booking in argument order is returned
 * as a `Conflict` (BR3.5). Cancelled bookings never conflict.
 */
export function checkOverlap(
  roomId: string,
  start: Date,
  end: Date,
  existingBookings: readonly Booking[]
): Result<Conflict | null> {
  if (!isNonEmptyString(roomId) || !Array.isArray(existingBookings)) {
    return err('MALFORMED_INPUT');
  }
  for (const booking of existingBookings) {
    if (!isValidBooking(booking)) {
      return err('MALFORMED_INPUT');
    }
  }
  const range = validateRangeInputs(start, end);
  if (!range.ok) {
    return err(range.reason);
  }
  const { startMin, endMin } = range;

  for (const booking of existingBookings) {
    if (booking.status !== 'confirmed' || booking.roomId !== roomId) {
      continue;
    }
    const bookingStartMin = minuteFloor(booking.startTime.getTime());
    const bookingEndMin = minuteFloor(booking.endTime.getTime());
    if (overlapsInterval(startMin, endMin, bookingStartMin, bookingEndMin)) {
      return ok({
        bookingId: booking.bookingId,
        roomId: booking.roomId,
        startTime: booking.startTime,
        endTime: booking.endTime
      });
    }
  }
  return ok(null);
}

/**
 * Pure caller-filtering helper (answered NFR-design Q5): returns the confirmed
 * bookings for `roomId` that overlap the UTC window `[start, end)` (end-exclusive,
 * minute precision). Exported as part of `SchedulingKernelV1` so U4 does not
 * reimplement pre-filtering. Malformed input returns `Result.err(MALFORMED_INPUT)`.
 */
export function filterBookingsForWindow(
  roomId: string,
  start: Date,
  end: Date,
  bookings: readonly Booking[]
): Result<Booking[]> {
  if (!isNonEmptyString(roomId) || !Array.isArray(bookings)) {
    return err('MALFORMED_INPUT');
  }
  for (const booking of bookings) {
    if (!isValidBooking(booking)) {
      return err('MALFORMED_INPUT');
    }
  }
  const range = validateRangeInputs(start, end);
  if (!range.ok) {
    return err(range.reason);
  }
  const { startMin, endMin } = range;

  const filtered: Booking[] = [];
  for (const booking of bookings) {
    if (booking.status !== 'confirmed' || booking.roomId !== roomId) {
      continue;
    }
    const bookingStartMin = minuteFloor(booking.startTime.getTime());
    const bookingEndMin = minuteFloor(booking.endTime.getTime());
    if (overlapsInterval(startMin, endMin, bookingStartMin, bookingEndMin)) {
      filtered.push(booking);
    }
  }
  return ok(filtered);
}

// ---------------------------------------------------------------------------
// computeAvailability (Contract 3, WF-2; BR3.6, BR3.7, FR4.1, FR4.2).
// Alternatives per answered NFR-design Q6: interval arithmetic — subtract the
// room's confirmed bookings from the day's business-hours window and pick the
// ≤ 3 nearest free-slot starts (BR3.7).
// ---------------------------------------------------------------------------

interface Interval {
  readonly startMin: number;
  readonly endMin: number;
}

/** Merge a sorted list of minute intervals, absorbing overlaps. */
function mergeIntervals(sorted: Interval[]): Interval[] {
  const merged: Interval[] = [];
  for (const interval of sorted) {
    const last = merged.length > 0 ? merged[merged.length - 1] : undefined;
    if (last !== undefined && interval.startMin <= last.endMin) {
      if (interval.endMin > last.endMin) {
        merged[merged.length - 1] = { startMin: last.startMin, endMin: interval.endMin };
      }
    } else {
      merged.push(interval);
    }
  }
  return merged;
}

/** Subtract the busy intervals from `[windowStartMin, windowEndMin)` (Q6 interval arithmetic). */
function freeIntervals(
  windowStartMin: number,
  windowEndMin: number,
  busy: Interval[]
): Interval[] {
  const free: Interval[] = [];
  let cursor = windowStartMin;
  for (const interval of busy) {
    const start = Math.max(interval.startMin, windowStartMin);
    const end = Math.min(interval.endMin, windowEndMin);
    if (start >= end) {
      continue;
    }
    if (start > cursor) {
      free.push({ startMin: cursor, endMin: start });
    }
    cursor = Math.max(cursor, end);
  }
  if (cursor < windowEndMin) {
    free.push({ startMin: cursor, endMin: windowEndMin });
  }
  return free;
}

/**
 * Compute free/busy availability for each room over a UTC time range
 * (Contract 3, WF-2). The range is validated exactly like
 * `validateBusinessHours` (WF-2 step 1) and any rejection is propagated as the
 * same `Result.err` envelope. Per room, a confirmed overlapping booking marks
 * the room unavailable with its `conflictingBooking` (BR3.6) and up to 3
 * nearest alternative slots are suggested nearest-first (BR3.7, answered Q6).
 */
export function computeAvailability(
  roomIds: readonly string[],
  start: Date,
  end: Date,
  existingBookings: readonly Booking[],
  config: BusinessHoursConfig
): Result<RoomAvailability[]> {
  if (!Array.isArray(roomIds) || roomIds.some((id) => !isNonEmptyString(id))) {
    return err('MALFORMED_INPUT');
  }
  if (!Array.isArray(existingBookings)) {
    return err('MALFORMED_INPUT');
  }
  for (const booking of existingBookings) {
    if (!isValidBooking(booking)) {
      return err('MALFORMED_INPUT');
    }
  }
  if (!isValidBusinessHoursConfig(config)) {
    return err('MALFORMED_INPUT');
  }

  // WF-2 step 1: propagate the validateBusinessHours outcome.
  const validation = validateBusinessHours(start, end, config);
  if (!validation.ok) {
    return validation;
  }

  const range = validateRangeInputs(start, end);
  if (!range.ok) {
    return err(range.reason);
  }
  const { startMin, endMin } = range;
  const durationMinutes = endMin - startMin;

  // The day's business-hours window for alternative computation (Q6).
  const window = windowForLocalDay(startMin * MS_PER_MINUTE, config);
  const windowStartMin = minuteFloor(window.startMs);
  const windowEndMin = minuteFloor(window.endMs);

  const results: RoomAvailability[] = [];
  for (const roomId of roomIds) {
    const overlap = checkOverlap(roomId, start, end, existingBookings);
    if (!overlap.ok) {
      return overlap;
    }
    if (overlap.value === null) {
      results.push({ roomId, available: true });
      continue;
    }

    // BR3.7 alternatives: subtract this room's confirmed bookings from the
    // day's window; keep free intervals that fit the requested duration and do
    // not overlap the requested range; pick the ≤ 3 nearest starts.
    const busy: Interval[] = existingBookings
      .filter((b) => b.roomId === roomId && b.status === 'confirmed')
      .map((b) => ({
        startMin: minuteFloor(b.startTime.getTime()),
        endMin: minuteFloor(b.endTime.getTime())
      }))
      .sort((a, b) => a.startMin - b.startMin);
    const candidates = freeIntervals(windowStartMin, windowEndMin, busy)
      .filter(
        (interval) =>
          interval.endMin - interval.startMin >= durationMinutes &&
          !overlapsInterval(startMin, endMin, interval.startMin, interval.endMin)
      )
      .map((interval) => ({ startMin: interval.startMin, distance: Math.abs(interval.startMin - startMin) }))
      .sort((a, b) => a.distance - b.distance || a.startMin - b.startMin)
      .slice(0, 3)
      .map(
        (candidate): TimeSlot => ({
          start: new Date(candidate.startMin * MS_PER_MINUTE),
          end: new Date((candidate.startMin + durationMinutes) * MS_PER_MINUTE)
        })
      );

    results.push({
      roomId,
      available: false,
      conflictingBooking: overlap.value,
      alternatives: candidates
    });
  }
  return ok(results);
}
