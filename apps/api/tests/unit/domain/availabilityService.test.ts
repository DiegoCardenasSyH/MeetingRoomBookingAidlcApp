import { describe, expect, it } from 'vitest';
import type { Logger } from 'pino';
import type { RoomServiceV1 } from '../../../src/domain/contracts/RoomServiceV1.js';
import { AvailabilityService } from '../../../src/domain/services/AvailabilityService.js';
import { ConfigService } from '../../../src/domain/services/ConfigService.js';
import { BookingOutsideHoursError, UpstreamTimeoutError } from '../../../src/domain/errors/BookingErrors.js';
import { FakeConfigRepository } from '../helpers/fakeConfigRepository.js';
import {
  ROOM_A,
  ROOM_B,
  TEST_NOW,
  confirmedBooking,
  monday,
  saturday,
} from '../../fixtures/bookings.js';

/**
 * AvailabilityService unit tests (plan Step 8, US3.1, US3.2). No DB — the
 * RoomServiceV1 collaborator and the config repository are stubbed; the fan-out
 * budgeting and the BR3.2 validation are what is under test.
 */

const noopLogger = {
  info: () => {},
  warn: () => {},
  error: () => {},
} as unknown as Logger;

const roomA = {
  roomId: ROOM_A,
  name: 'Sala A',
  capacity: 8,
  location: 'Floor 1',
  status: 'active' as const,
};
const roomB = {
  roomId: ROOM_B,
  name: 'Sala B',
  capacity: 4,
  location: 'Floor 2',
  status: 'active' as const,
};

function buildHarness(params?: {
  rooms?: typeof roomA[];
  bookings?: ReturnType<typeof confirmedBooking>[];
  hangGetBookings?: boolean;
  fanoutTimeoutMs?: number;
}) {
  const configService = new ConfigService({
    configRepository: new FakeConfigRepository(),
    now: () => TEST_NOW.getTime(),
  });
  let getBookingsCalls = 0;
  const roomService: RoomServiceV1 = {
    getRooms: async () => params?.rooms ?? [roomA, roomB],
    getBookings: async () => {
      getBookingsCalls += 1;
      if (params?.hangGetBookings) {
        return new Promise(() => {}); // never settles — the deadline must fire
      }
      return params?.bookings ?? [];
    },
  };
  const service = new AvailabilityService({
    roomService,
    configService,
    logger: noopLogger,
    fanoutTimeoutMs: params?.fanoutTimeoutMs ?? 2_000,
    now: () => TEST_NOW,
  });
  return { service, calls: () => getBookingsCalls };
}

describe('AvailabilityService (US3.1, US3.2)', () => {
  it('answers availability for every active room with room details (BR3.1, FR4.1–FR4.3)', async () => {
    const h = buildHarness();
    const results = await h.service.getAvailability({
      startTime: monday(9),
      endTime: monday(10),
    });
    expect(results).toHaveLength(2);
    expect(results.map((r) => r.roomId).sort()).toEqual([ROOM_A, ROOM_B].sort());
    for (const result of results) {
      expect(result.available).toBe(true);
      expect(result.room).toMatchObject({ roomId: result.roomId });
    }
    expect(h.calls()).toBe(2);
  });

  it('marks a room unavailable with the conflicting booking when it is busy (BR3.1)', async () => {
    const conflict = confirmedBooking({ roomId: ROOM_A, startTime: monday(9), endTime: monday(10) });
    const h = buildHarness({ bookings: [conflict] });
    const results = await h.service.getAvailability({
      startTime: monday(9),
      endTime: monday(10),
    });
    const roomAResult = results.find((r) => r.roomId === ROOM_A);
    const roomBResult = results.find((r) => r.roomId === ROOM_B);
    expect(roomAResult?.available).toBe(false);
    expect(roomAResult?.conflictingBooking?.bookingId).toBe(conflict.bookingId);
    expect(roomBResult?.available).toBe(true);
  });

  it('rejects a wholly-out-of-hours range with a 400 (BR3.2)', async () => {
    const h = buildHarness();
    await expect(
      h.service.getAvailability({ startTime: saturday(9), endTime: saturday(10) }),
    ).rejects.toBeInstanceOf(BookingOutsideHoursError);
  });

  it('fails the whole request with a 503-class error when the fan-out exceeds the budget — no partial answer (Q3, REL-u4.3)', async () => {
    const h = buildHarness({ hangGetBookings: true, fanoutTimeoutMs: 30 });
    await expect(
      h.service.getAvailability({ startTime: monday(9), endTime: monday(10) }),
    ).rejects.toBeInstanceOf(UpstreamTimeoutError);
  });
});
