import { describe, expect, it } from 'vitest';
import { validateBusinessHours } from './kernel.js';
import type { BusinessHoursConfig } from './types.js';

const UTC_WEEKDAY_CONFIG: BusinessHoursConfig = {
  days: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
  startTime: '08:00',
  endTime: '18:00',
  timezone: 'UTC'
};

/** A UTC instant at least 7 days in the future, guaranteed to land on a configured weekday. */
function futureWeekdayUtc(dayOffsetFromMonday: number, hour: number, minute: number): Date {
  const now = new Date();
  const candidate = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate() + 7 + dayOffsetFromMonday,
      hour,
      minute,
      0,
      0
    )
  );
  const day = candidate.getUTCDay(); // 0 = Sunday
  const shiftToWeekday = day === 0 ? 1 : day === 6 ? 2 : 0;
  candidate.setUTCDate(candidate.getUTCDate() + shiftToWeekday);
  return candidate;
}

function futureRange(
  startHour: number,
  startMinute: number,
  endHour: number,
  endMinute: number
): { start: Date; end: Date } {
  const start = futureWeekdayUtc(0, startHour, startMinute);
  const end = new Date(start.getTime());
  end.setUTCHours(endHour, endMinute, 0, 0);
  if (end.getTime() <= start.getTime()) {
    end.setUTCDate(end.getUTCDate() + 1);
  }
  return { start, end };
}

describe('validateBusinessHours (WF-3)', () => {
  it('accepts a valid future in-hours range (happy path)', () => {
    const { start, end } = futureRange(10, 0, 11, 0);
    const result = validateBusinessHours(start, end, UTC_WEEKDAY_CONFIG);
    expect(result).toEqual({ ok: true, value: { valid: true } });
  });

  it('rejects inverted and zero-duration ranges with INVALID_RANGE (BR3.2)', () => {
    const base = futureWeekdayUtc(0, 10, 0);
    const invertedStart = base;
    const invertedEnd = new Date(base.getTime() - 60 * 60 * 1000);
    const inverted = validateBusinessHours(invertedStart, invertedEnd, UTC_WEEKDAY_CONFIG);
    expect(inverted).toEqual({ ok: false, error: { reason: 'INVALID_RANGE' } });

    const at = futureWeekdayUtc(0, 10, 0);
    const zero = validateBusinessHours(at, at, UTC_WEEKDAY_CONFIG);
    expect(zero).toEqual({ ok: false, error: { reason: 'INVALID_RANGE' } });
  });

  it('rejects a past start with PAST_START (BR3.11)', () => {
    const start = new Date(Date.now() - 60 * 60 * 1000);
    const end = new Date(Date.now() + 60 * 60 * 1000);
    const result = validateBusinessHours(start, end, UTC_WEEKDAY_CONFIG);
    expect(result).toEqual({ ok: false, error: { reason: 'PAST_START' } });
  });

  it('rejects durations outside min/max bounds with DURATION_OUT_OF_BOUNDS (BR3.10)', () => {
    // Sub-minute range: positive raw span, zero at minute precision → below minimum.
    const base = futureWeekdayUtc(0, 10, 0);
    const subMinute = new Date(base.getTime() + 30 * 1000);
    expect(validateBusinessHours(base, subMinute, UTC_WEEKDAY_CONFIG)).toEqual({
      ok: false,
      error: { reason: 'DURATION_OUT_OF_BOUNDS' }
    });

    const long = futureRange(8, 0, 18, 1); // 601 minutes > maximum
    expect(validateBusinessHours(long.start, long.end, UTC_WEEKDAY_CONFIG)).toEqual({
      ok: false,
      error: { reason: 'DURATION_OUT_OF_BOUNDS' }
    });
  });

  it('rejects a range partially outside business hours with OUTSIDE_HOURS (BR3.1)', () => {
    const { start, end } = futureRange(17, 30, 18, 30);
    const result = validateBusinessHours(start, end, UTC_WEEKDAY_CONFIG);
    expect(result).toEqual({ ok: false, error: { reason: 'OUTSIDE_HOURS' } });
  });

  it('applies the boundary rule: 17:59–18:00 valid, 18:00–18:01 invalid (BR3.12)', () => {
    const valid = futureRange(17, 59, 18, 0);
    expect(validateBusinessHours(valid.start, valid.end, UTC_WEEKDAY_CONFIG)).toEqual({
      ok: true,
      value: { valid: true }
    });

    const invalid = futureRange(18, 0, 18, 1);
    expect(validateBusinessHours(invalid.start, invalid.end, UTC_WEEKDAY_CONFIG)).toEqual({
      ok: false,
      error: { reason: 'OUTSIDE_HOURS' }
    });
  });

  it('evaluates the window per calendar day across a spring-forward DST transition (SD5, Q3)', () => {
    // America/New_York: 2027-03-13 is EST (UTC-5), 2027-03-14 is EDT (UTC-4);
    // the spring-forward transition happens 2027-03-14 02:00 local.
    const nyConfig: BusinessHoursConfig = {
      days: ['saturday', 'sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
      startTime: '08:00',
      endTime: '18:00',
      timezone: 'America/New_York'
    };
    // Both instants are 08:00 local on their own calendar day — the same wall
    // clock maps to different UTC instants on each side of the transition.
    const beforeTransition = new Date(Date.UTC(2027, 2, 13, 13, 0)); // 08:00 EST
    const beforeEnd = new Date(Date.UTC(2027, 2, 13, 14, 0)); // 09:00 EST
    const afterTransition = new Date(Date.UTC(2027, 2, 14, 12, 0)); // 08:00 EDT
    const afterEnd = new Date(Date.UTC(2027, 2, 14, 13, 0)); // 09:00 EDT

    expect(validateBusinessHours(beforeTransition, beforeEnd, nyConfig)).toEqual({
      ok: true,
      value: { valid: true }
    });
    expect(validateBusinessHours(afterTransition, afterEnd, nyConfig)).toEqual({
      ok: true,
      value: { valid: true }
    });
  });
});
