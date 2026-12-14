/**
 * SchedulingKernel type module (u3-scheduling, SchedulingUnit).
 *
 * Implements the Contract 3 value objects and the generic `Result<T, KernelError>`
 * envelope (NFR-design answered Q2 / security-design SD2): every public kernel
 * function returns `Result<T>` and reports malformed input through the closed
 * reason-code set — never by throwing.
 *
 * Pure types and pure helpers only: no I/O, no module-level mutable state (BR3.8, TS2).
 */

/** Closed set of deterministic kernel error reasons (security-design SD2). No free-form strings. */
export type KernelErrorReason =
  | 'MALFORMED_INPUT'
  | 'INVALID_RANGE'
  | 'OUTSIDE_HOURS'
  | 'PAST_START'
  | 'DURATION_OUT_OF_BOUNDS';

/** The complete, exhaustive list of valid `KernelErrorReason` values (closed set, SD2). */
export const KERNEL_ERROR_REASONS: readonly KernelErrorReason[] = [
  'MALFORMED_INPUT',
  'INVALID_RANGE',
  'OUTSIDE_HOURS',
  'PAST_START',
  'DURATION_OUT_OF_BOUNDS'
] as const;

/** Uniform kernel error payload: reason code only, nothing environment-specific (SD2, SD7). */
export interface KernelError {
  readonly reason: KernelErrorReason;
}

/**
 * Generic result envelope wrapped around every public kernel return value
 * (NFR-design answered Q2). `ok: true` carries the value; `ok: false` carries
 * a `KernelError` with a reason from the closed set.
 */
export type Result<T, E = KernelError> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

/** Construct a successful `Result` wrapping `value`. */
export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

/** Construct a failed `Result` carrying a kernel error reason from the closed set. */
export function err(reason: KernelErrorReason): Result<never, KernelError> {
  return { ok: false, error: { reason } };
}

/** Type guard: is `value` a reason code in the closed set? */
export function isKernelErrorReason(value: unknown): value is KernelErrorReason {
  return (
    typeof value === 'string' &&
    (KERNEL_ERROR_REASONS as readonly string[]).includes(value)
  );
}

/** Booking data shape passed in by the caller (Contract 3; owned by BookingUnit). */
export interface Booking {
  readonly bookingId: string;
  readonly roomId: string;
  readonly userId: string;
  readonly startTime: Date;
  readonly endTime: Date;
  readonly status: 'confirmed' | 'cancelled';
}

/** Overlap-check outcome: describes the first conflicting booking (BR3.5, SD7 — metadata-minimal). */
export interface Conflict {
  readonly bookingId: string;
  readonly roomId: string;
  readonly startTime: Date;
  readonly endTime: Date;
}

/** Availability result for a single room (BR3.6). `alternatives` carries the BR3.7
 * suggested free slots (up to 3, nearest-first) present only when `available` is false. */
export interface RoomAvailability {
  readonly roomId: string;
  readonly available: boolean;
  readonly conflictingBooking?: Conflict;
  readonly alternatives?: TimeSlot[];
}

/** A suggested alternative slot (BR3.7). */
export interface TimeSlot {
  readonly start: Date;
  readonly end: Date;
}

/** Business-hours validation outcome (entities.md ValidationResult). */
export type ValidationResult =
  | { readonly valid: true }
  | { readonly valid: false; readonly reason: 'OUTSIDE_HOURS' | 'INVALID_RANGE' };

/** Business hours configuration read from the caller (ConfigComponent); read-only for the kernel. */
export interface BusinessHoursConfig {
  readonly days: readonly string[];
  readonly startTime: string;
  readonly endTime: string;
  readonly timezone: string;
}

const WEEKDAY_NAMES: readonly string[] = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday'
];

const HHMM_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Malformed-config detection helper (security-design SD1): validates that
 * `value` is a well-formed `BusinessHoursConfig` — object shape, known day
 * names, `HH:MM` window with startTime before endTime, and a timezone string
 * the platform recognizes as an IANA identifier (or `UTC`).
 */
export function isValidBusinessHoursConfig(value: unknown): value is BusinessHoursConfig {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const config = value as Partial<BusinessHoursConfig>;
  if (!Array.isArray(config.days) || config.days.length === 0) {
    return false;
  }
  for (const day of config.days) {
    if (typeof day !== 'string' || !WEEKDAY_NAMES.includes(day)) {
      return false;
    }
  }
  if (
    typeof config.startTime !== 'string' ||
    typeof config.endTime !== 'string' ||
    !HHMM_PATTERN.test(config.startTime) ||
    !HHMM_PATTERN.test(config.endTime)
  ) {
    return false;
  }
  if (config.startTime >= config.endTime) {
    return false;
  }
  if (typeof config.timezone !== 'string' || config.timezone.length === 0) {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: config.timezone });
  } catch {
    return false;
  }
  return true;
}
