import { describe, expect, it } from 'vitest';
import { computeAvailability } from './kernel.js';
import type { Booking, BusinessHoursConfig } from './types.js';

const DAY = Date.UTC(2027, 5, 15, 0, 0); // 2027-06-15, a Tuesday, UTC — future weekday

const CONFIG: BusinessHoursConfig = {
  days: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
  startTime: '08:00',
  endTime: '18:00',
  timezone: 'UTC'
};

function at(hour: number, minute: number): Date {
  return new Date(DAY + hour * 60 * 60 * 1000 + minute * 60 * 1000);
}

function booking(bookingId: string, roomId: string, start: Date, end: Date): Booking {
  return { bookingId, roomId, userId: 'user-1', startTime: start, endTime: end, status: 'confirmed' };
}

describe('computeAvailability (WF-2)', () => {
  it('reports every room available when all rooms are free (BR3.6, FR4.1)', () => {
    const result = computeAvailability(['room-a', 'room-b'], at(10, 0), at(11, 0), [], CONFIG);
    expect(result).toEqual({
      ok: true,
      value: [
        { roomId: 'room-a', available: true },
        { roomId: 'room-b', available: true }
      ]
    });
  });

  it('marks unavailable rooms with conflictingBooking and ≤ 3 nearest alternatives nearest-first (BR3.6, BR3.7, Q6)', () => {
    const existing = [
      booking('b1', 'room-a', at(9, 0), at(12, 0)),
      booking('b2', 'room-a', at(13, 0), at(14, 0))
    ];
    const result = computeAvailability(['room-a'], at(9, 30), at(10, 30), existing, CONFIG);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error('expected ok result');
    }
    const room = result.value[0] as {
      roomId: string;
      available: boolean;
      conflictingBooking?: { bookingId: string };
      alternatives?: { start: Date; end: Date }[];
    };
    expect(room.roomId).toBe('room-a');
    expect(room.available).toBe(false);
    expect(room.conflictingBooking).toEqual({
      bookingId: 'b1',
      roomId: 'room-a',
      startTime: at(9, 0),
      endTime: at(12, 0)
    });
    // Free intervals after subtracting bookings: 08:00–09:00, 12:00–13:00, 14:00–18:00.
    // Distances from the requested 09:30 start: 08:00 (1.5 h), 12:00 (2.5 h), 14:00 (4.5 h).
    expect(room.alternatives).toEqual([
      { start: at(8, 0), end: at(9, 0) },
      { start: at(12, 0), end: at(13, 0) },
      { start: at(14, 0), end: at(15, 0) }
    ]);
  });

  it('propagates the Result.err envelope for an invalid range (WF-2 step 1)', () => {
    const result = computeAvailability(['room-a'], at(11, 0), at(10, 0), [], CONFIG);
    expect(result).toEqual({ ok: false, error: { reason: 'INVALID_RANGE' } });

    const outside = computeAvailability(['room-a'], at(19, 0), at(20, 0), [], CONFIG);
    expect(outside).toEqual({ ok: false, error: { reason: 'OUTSIDE_HOURS' } });

    const malformed = computeAvailability(
      ['room-a'],
      at(10, 0),
      at(11, 0),
      [{ broken: true } as unknown as Booking],
      CONFIG
    );
    expect(malformed).toEqual({ ok: false, error: { reason: 'MALFORMED_INPUT' } });
  });
});
