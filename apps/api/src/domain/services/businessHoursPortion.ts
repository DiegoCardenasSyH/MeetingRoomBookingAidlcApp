import type { Holiday } from '../entities/Config.js';

/**
 * In-hours portion computation for BR1.2 / BR3.2: a requested UTC range is
 * reduced to the parts that fall inside the configured business-hours window
 * (per local calendar day in the config's IANA timezone, skipping
 * non-business days and holidays). An empty result means the range is wholly
 * outside business hours → HTTP 400 OUTSIDE_HOURS; a partial result is the
 * straddling case, whose in-hours portion is what the overlap check and
 * availability compute enforce.
 */

/** One half-open in-hours interval in UTC. */
export interface TimePortion {
  readonly start: Date;
  readonly end: Date;
}

const MAX_DAYS = 400;

const WEEKDAY_NAMES: readonly string[] = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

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
    hourCycle: 'h23',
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
    minute: parts['minute'] as number,
  };
}

/** Interpret the wall-clock reading of `epochMs` in `timezone` as if it were UTC. */
function wallAsUtc(epochMs: number, timezone: string): number {
  const p = wallParts(epochMs, timezone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
}

/**
 * Convert a local wall-clock time (Y/M/D H:M) in `timezone` to its UTC epoch-ms
 * instant, iterating to convergence so DST offsets are resolved per calendar
 * day (same approach as the scheduling kernel).
 */
function localToEpochMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timezone: string,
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
  return { hour: Number(value.slice(0, 2)), minute: Number(value.slice(3, 5)) };
}

/** The local calendar date of `epochMs` in `timezone`, as `YYYY-MM-DD`. */
function localDateKey(epochMs: number, timezone: string): string {
  const p = wallParts(epochMs, timezone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/** The minimal business-hours shape the helper needs (kernel-compatible). */
interface HoursWindow {
  readonly days: readonly string[];
  readonly startTime: string;
  readonly endTime: string;
  readonly timezone: string;
}

/**
 * Splits the requested UTC range `[start, end)` into its in-hours portions.
 * Returns the merged, ordered portions; an empty array means the whole range
 * lies outside business hours (or on non-business days/holidays).
 */
export function inHoursPortions(
  start: Date,
  end: Date,
  config: HoursWindow,
  holidays: readonly Holiday[],
): TimePortion[] {
  const holidayDates = new Set(holidays.map((holiday) => holiday.date));
  const businessDays = new Set<string>(config.days);
  const open = parseHHMM(config.startTime);
  const close = parseHHMM(config.endTime);

  const portions: TimePortion[] = [];
  const startWall = wallParts(start.getTime(), config.timezone);
  let year = startWall.year;
  let month = startWall.month;
  let day = startWall.day;

  for (let i = 0; i < MAX_DAYS; i += 1) {
    const dayKey = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    // Weekday of the local calendar date (the UTC-noon proxy carries it).
    const weekday = WEEKDAY_NAMES[new Date(Date.UTC(year, month - 1, day)).getUTCDay()] as string;
    const windowStartMs = localToEpochMs(year, month, day, open.hour, open.minute, config.timezone);
    const windowEndMs = localToEpochMs(year, month, day, close.hour, close.minute, config.timezone);

    if (businessDays.has(weekday) && !holidayDates.has(dayKey)) {
      const portionStart = Math.max(start.getTime(), windowStartMs);
      const portionEnd = Math.min(end.getTime(), windowEndMs);
      if (portionStart < portionEnd) {
        const previous = portions[portions.length - 1];
        if (previous && previous.end.getTime() === portionStart) {
          // Contiguous in-hours time merges into one portion.
          portions[portions.length - 1] = { start: previous.start, end: new Date(portionEnd) };
        } else {
          portions.push({ start: new Date(portionStart), end: new Date(portionEnd) });
        }
      }
    }

    if (windowEndMs >= end.getTime()) {
      break;
    }
    // Advance the local calendar date: the UTC-noon proxy of the current date
    // plus 24 h always lands on the next local calendar date.
    const nextDayProxy = new Date(Date.UTC(year, month - 1, day, 12) + 86_400_000);
    year = nextDayProxy.getUTCFullYear();
    month = nextDayProxy.getUTCMonth() + 1;
    day = nextDayProxy.getUTCDate();
  }

  return portions;
}

/** Minute-precision check for boundary validation (entities.md). */
export function isMinutePrecision(value: Date): boolean {
  return value.getUTCSeconds() === 0 && value.getUTCMilliseconds() === 0;
}

export { localDateKey };
