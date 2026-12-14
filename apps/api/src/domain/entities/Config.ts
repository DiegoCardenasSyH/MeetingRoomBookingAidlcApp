/**
 * Config entities — u4-booking (BookingUnit), ConfigComponent (entities.md).
 *
 * Global singletons read by the domain (cached with a 60 s TTL) and written
 * only by admins (BR4.2, BR4.3, BR4.4): business hours, the holiday calendar
 * and the per-user rate-limit settings.
 */

/** Weekday names accepted by `BusinessHoursConfig.days` and the scheduling kernel. */
export const WEEKDAY_NAMES = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;

export type WeekdayName = (typeof WEEKDAY_NAMES)[number];

/**
 * Global business hours (BR4.2): which days count as business days, the daily
 * open window (`HH:MM`) and the IANA timezone the window is expressed in.
 * Singleton row; defaults to Mon–Fri 08:00–18:00.
 */
export interface BusinessHoursConfig {
  /** Singleton key, e.g. `business-hours`. */
  readonly configKey: string;
  /** Business days of the week (weekday names). */
  readonly days: readonly WeekdayName[];
  /** Daily window open time, `HH:MM` in `timezone`. */
  readonly startTime: string;
  /** Daily window close time, `HH:MM` in `timezone`; must be > startTime. */
  readonly endTime: string;
  /** IANA timezone the window is expressed in (invalid → HTTP 400). */
  readonly timezone: string;
}

/**
 * Per-user rate-limit settings for the booking endpoints (BR4.4). Stored and
 * served by this unit; in this deployment the enforcement point is the
 * app-edge middleware documented in infrastructure-design (the recorded
 * BR4.4 deviation from gateway enforcement).
 */
export interface RateLimitConfig {
  /** Singleton key, e.g. `rate-limit`. */
  readonly configKey: string;
  /** Allowed requests per user per window; ≥ 1; default 10. */
  readonly requestsPerMinute: number;
  /** Sliding-window length in seconds; ≥ 1; default 60. */
  readonly windowSeconds: number;
}

/**
 * A calendar date on which no business hours apply — treated as a
 * non-business day for validation and availability (BR4.3).
 */
export interface Holiday {
  /** Calendar date, `YYYY-MM-DD` (the config timezone's calendar). */
  readonly date: string;
  /** Human-readable name, 1–200 chars. */
  readonly name: string;
}
