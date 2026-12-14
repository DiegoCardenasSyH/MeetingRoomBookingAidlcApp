import { describe, expect, it } from 'vitest';
import { checkOverlap, filterBookingsForWindow } from './kernel.js';
import type { Booking } from './types.js';

/** A fixed future weekday (deterministic base instant, well beyond any test run date). */
const DAY = Date.UTC(2027, 5, 15, 0, 0); // 2027-06-15 (a Tuesday), UTC

function at(hour: number, minute: number): Date {
  return new Date(DAY + hour * 60 * 60 * 1000 + minute * 60 * 1000);
}

function booking(
  bookingId: string,
  roomId: string,
  start: Date,
  end: Date,
  status: 'confirmed' | 'cancelled' = 'confirmed'
): Booking {
  return { bookingId, roomId, userId: 'user-1', startTime: start, endTime: end, status };
}

describe('checkOverlap (WF-1)', () => {
  it('returns null for a free window (happy path)', () => {
    const result = checkOverlap('room-a', at(10, 0), at(11, 0), [
      booking('b1', 'room-a', at(12, 0), at(13, 0))
    ]);
    expect(result).toEqual({ ok: true, value: null });
  });

  it('returns the first conflicting booking on direct overlap (BR3.5)', () => {
    const conflicting = booking('b1', 'room-a', at(10, 30), at(11, 30));
    const later = booking('b2', 'room-a', at(11, 0), at(12, 0));
    const result = checkOverlap('room-a', at(10, 0), at(11, 0), [conflicting, later]);
    expect(result).toEqual({
      ok: true,
      value: {
        bookingId: 'b1',
        roomId: 'room-a',
        startTime: conflicting.startTime,
        endTime: conflicting.endTime
      }
    });
  });

  it('allows adjacent bookings (end == start, end-exclusive, BR3.3)', () => {
    const result = checkOverlap('room-a', at(10, 0), at(11, 0), [
      booking('b1', 'room-a', at(9, 0), at(10, 0)),
      booking('b2', 'room-a', at(11, 0), at(12, 0))
    ]);
    expect(result).toEqual({ ok: true, value: null });
  });

  it('returns Result.err(MALFORMED_INPUT) — never throws — for malformed input (SD1)', () => {
    // null room id
    expect(
      checkOverlap(null as unknown as string, at(10, 0), at(11, 0), [])
    ).toEqual({ ok: false, error: { reason: 'MALFORMED_INPUT' } });
    // non-Date times
    expect(
      checkOverlap('room-a', '10:00' as unknown as Date, at(11, 0), [])
    ).toEqual({ ok: false, error: { reason: 'MALFORMED_INPUT' } });
    // bookings not an array
    expect(
      checkOverlap('room-a', at(10, 0), at(11, 0), null as unknown as Booking[])
    ).toEqual({ ok: false, error: { reason: 'MALFORMED_INPUT' } });
    // malformed booking entries (missing fields, null times, bad status)
    const malformed: unknown[] = [
      { roomId: 'room-a' },
      booking('b1', 'room-a', null as unknown as Date, at(11, 0)),
      booking('b1', 'room-a', at(10, 0), at(11, 0), 'pending' as 'confirmed'),
      'not-a-booking'
    ];
    for (const bad of malformed) {
      const result = checkOverlap('room-a', at(10, 0), at(11, 0), [bad as Booking]);
      expect(result).toEqual({ ok: false, error: { reason: 'MALFORMED_INPUT' } });
    }
  });

  it('rejects decade-spanning and overflow-prone ranges deterministically (SD4)', () => {
    // Decade-spanning range → MALFORMED_INPUT per SD4.
    const decadeStart = new Date(Date.UTC(2027, 0, 1, 10, 0));
    const decadeEnd = new Date(decadeStart.getTime() + 11 * 366 * 24 * 60 * 60 * 1000);
    expect(checkOverlap('room-a', decadeStart, decadeEnd, [])).toEqual({
      ok: false,
      error: { reason: 'MALFORMED_INPUT' }
    });
    // Overflow-prone epoch (beyond the ECMAScript Date range) → MALFORMED_INPUT.
    const overflow = new Date(NaN);
    expect(checkOverlap('room-a', overflow, at(11, 0), [])).toEqual({
      ok: false,
      error: { reason: 'MALFORMED_INPUT' }
    });
  });

  it('checks 1,000 caller-filtered bookings in under 5 ms (NFR1.2.1, answered Q4)', () => {
    const probeStart = at(10, 0);
    const probeEnd = at(11, 0);
    // 1,000 confirmed bookings for the room, none overlapping the probe window,
    // built outside the timed region.
    const bookings: Booking[] = [];
    for (let i = 0; i < 1000; i += 1) {
      const startMinute = 600 + (i % 480); // 10:00 .. 17:59 band, rotated
      const offsetMs = (startMinute + 60 * (i % 3 === 0 ? 2 : 3)) * 60 * 1000;
      bookings.push(
        booking(
          `b${i}`,
          'room-a',
          new Date(DAY + offsetMs),
          new Date(DAY + offsetMs + 30 * 60 * 1000)
        )
      );
    }
    const filtered = filterBookingsForWindow('room-a', probeStart, probeEnd, bookings);
    expect(filtered.ok).toBe(true);

    const began = performance.now();
    const result = checkOverlap('room-a', probeStart, probeEnd, bookings);
    const elapsedMs = performance.now() - began;
    expect(result).toEqual({ ok: true, value: null });
    expect(elapsedMs).toBeLessThan(5);
  });
});

describe('filterBookingsForWindow (answered Q5)', () => {
  it('filters by room and end-exclusive window, dropping cancelled bookings', () => {
    const result = filterBookingsForWindow('room-a', at(10, 0), at(12, 0), [
      booking('b1', 'room-a', at(9, 0), at(10, 0)), // adjacent before — excluded
      booking('b2', 'room-a', at(10, 30), at(11, 30)), // inside — included
      booking('b3', 'room-b', at(10, 30), at(11, 30)), // other room — excluded
      booking('b4', 'room-a', at(11, 0), at(12, 30), 'cancelled'), // cancelled — excluded
      booking('b5', 'room-a', at(12, 0), at(13, 0)) // adjacent after — excluded
    ]);
    expect(result).toEqual({ ok: true, value: [
      expect.objectContaining({ bookingId: 'b2' })
    ] });
  });

  it('propagates MALFORMED_INPUT without throwing (SD1)', () => {
    expect(
      filterBookingsForWindow('room-a', at(10, 0), at(11, 0), [{ nope: true } as unknown as Booking])
    ).toEqual({ ok: false, error: { reason: 'MALFORMED_INPUT' } });
  });
});
