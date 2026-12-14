import { describe, expect, it } from 'vitest';
import type { Logger } from 'pino';
import type { AuditEvent, AuditServiceV1 } from '../../../src/audit/audit.service.js';
import type { QueryExecutor } from '../../../src/domain/repositories/RoomRepository.js';
import type { RoomServiceV1 } from '../../../src/domain/contracts/RoomServiceV1.js';
import { Room } from '../../../src/domain/entities/Room.js';
import { BookingService } from '../../../src/domain/services/BookingService.js';
import { ConfigService } from '../../../src/domain/services/ConfigService.js';
import {
  BookingAlreadyStartedError,
  BookingForbiddenError,
  BookingNotFoundError,
  BookingOutsideHoursError,
  IdempotencyKeyConflictError,
} from '../../../src/domain/errors/BookingErrors.js';
import { FakeBookingRepository } from '../helpers/fakeBookingRepository.js';
import { FakeConfigRepository } from '../helpers/fakeConfigRepository.js';
import {
  ADMIN_1,
  EMPLOYEE_1,
  EMPLOYEE_2,
  ROOM_A,
  TEST_NOW,
  confirmedBooking,
  monday,
  saturday,
} from '../../fixtures/bookings.js';

/**
 * BookingService unit tests (plan Step 8, US4.1–US4.5, US5.1–US5.2). No DB —
 * repositories, kernel, audit and auth are stubbed; the service logic
 * (idempotency ordering, kernel calls, same-transaction audit, cancel
 * policy) is what is under test.
 */

const noopLogger = {
  info: () => {},
  warn: () => {},
  error: () => {},
} as unknown as Logger;

const activeRoom: Room = {
  roomId: ROOM_A,
  name: 'Sala A',
  capacity: 8,
  location: 'Floor 1',
  status: 'active',
};

interface Harness {
  service: BookingService;
  bookingRepo: FakeBookingRepository;
  configRepo: FakeConfigRepository;
  configService: ConfigService;
  auditEvents: AuditEvent[];
  setAuditFailure(failing: boolean): void;
  setRooms(rooms: Room[]): void;
  setRoomBookings(bookings: ReturnType<typeof confirmedBooking>[]): void;
}

function buildHarness(params?: { now?: Date }): Harness {
  const bookingRepo = new FakeBookingRepository();
  const configRepo = new FakeConfigRepository();
  const configService = new ConfigService({
    configRepository: configRepo,
    now: () => TEST_NOW.getTime(),
  });
  let rooms: Room[] = [activeRoom];
  let roomBookings: ReturnType<typeof confirmedBooking>[] = [];
  const auditEvents: AuditEvent[] = [];
  let auditFailing = false;
  const auditFor = (_conn: QueryExecutor): AuditServiceV1 => ({
    logEvent: async (event: AuditEvent) => {
      if (auditFailing) {
        throw new Error('audit store unavailable');
      }
      auditEvents.push(event);
    },
  });
  const roomService: RoomServiceV1 = {
    getRooms: async () => rooms,
    getBookings: async () => roomBookings,
  };
  const service = new BookingService({
    bookingRepository: bookingRepo,
    configService,
    roomService,
    auditFor,
    logger: noopLogger,
    now: () => params?.now ?? TEST_NOW,
  });
  return {
    service,
    bookingRepo,
    configRepo,
    configService,
    auditEvents,
    setAuditFailure: (failing) => {
      auditFailing = failing;
    },
    setRooms: (next) => {
      rooms = next;
    },
    setRoomBookings: (next) => {
      roomBookings = next;
    },
  };
}

function createInput(overrides?: Partial<Parameters<BookingService['createBooking']>[0]>) {
  return {
    requester: { userId: EMPLOYEE_1, role: 'employee' as const },
    idempotencyKey: crypto.randomUUID(),
    roomId: ROOM_A,
    startTime: monday(9),
    endTime: monday(10),
    ...overrides,
  };
}

describe('BookingService — create (US4.1)', () => {
  it('creates a booking and writes the audit event in the same transaction (FR3.2, FR6.1)', async () => {
    const h = buildHarness();
    const result = await h.service.createBooking(createInput());
    expect(result.outcome).toBe('created');
    expect(result.booking.status).toBe('confirmed');
    expect(h.auditEvents).toHaveLength(1);
    expect(h.auditEvents[0]?.eventType).toBe('BookingCreated');
  });

  it('replays the original booking for the same idempotency key and payload without a second row (BR1.5)', async () => {
    const h = buildHarness();
    const input = createInput();
    await h.service.createBooking(input);
    const replay = await h.service.createBooking(input);
    expect(replay.outcome).toBe('replayed');
    expect(replay.booking.bookingId).toBe((await h.bookingRepo.store.values().next()).value?.bookingId);
    expect(h.bookingRepo.insertCalls).toBe(1);
    expect(h.auditEvents).toHaveLength(1);
  });

  it('rejects a reused idempotency key with a different payload (BR1.5)', async () => {
    const h = buildHarness();
    const input = createInput();
    await h.service.createBooking(input);
    await expect(
      h.service.createBooking({ ...input, startTime: monday(11), endTime: monday(12) }),
    ).rejects.toBeInstanceOf(IdempotencyKeyConflictError);
  });

  it('rejects an overlap with the conflict details and same-room suggestions (BR1.3, BR3.3)', async () => {
    const h = buildHarness();
    h.setRoomBookings([confirmedBooking({ startTime: monday(9), endTime: monday(10) })]);
    const error = await h.service
      .createBooking(createInput({ startTime: monday(9, 30), endTime: monday(10, 30) }))
      .catch((caught: unknown) => caught);
    expect((error as { statusCode?: number }).statusCode).toBe(409);
    const overlap = error as { conflict?: unknown; suggestions?: unknown[] };
    expect(overlap.conflict).toMatchObject({ roomId: ROOM_A });
    expect(overlap.suggestions?.length).toBeGreaterThanOrEqual(1);
    expect(overlap.suggestions?.length).toBeLessThanOrEqual(3);
    expect(h.bookingRepo.insertCalls).toBe(0);
  });

  it('rejects a wholly-out-of-hours range with a 400 (BR1.2)', async () => {
    const h = buildHarness();
    await expect(
      h.service.createBooking(createInput({ startTime: saturday(9), endTime: saturday(10) })),
    ).rejects.toBeInstanceOf(BookingOutsideHoursError);
  });

  it('allows adjacent bookings — end-exclusive ranges do not conflict (BR1.4)', async () => {
    const h = buildHarness();
    h.setRoomBookings([confirmedBooking({ startTime: monday(9), endTime: monday(10) })]);
    const result = await h.service.createBooking(
      createInput({ startTime: monday(10), endTime: monday(11) }),
    );
    expect(result.outcome).toBe('created');
  });

  it('rejects an unknown or inactive room with a 404 (Workflow 1 step 2)', async () => {
    const h = buildHarness();
    h.setRooms([]);
    await expect(h.service.createBooking(createInput())).rejects.toBeInstanceOf(
      BookingNotFoundError,
    );
  });

  it('rolls the booking back when the audit write fails — no row, no audit (BR4.1)', async () => {
    const h = buildHarness();
    h.setAuditFailure(true);
    await expect(h.service.createBooking(createInput())).rejects.toThrow('audit store unavailable');
    expect(h.bookingRepo.store.size).toBe(0);
    expect(h.auditEvents).toHaveLength(0);
  });
});

describe('BookingService — cancel (US5.1, US5.2)', () => {
  it('lets the owner cancel before the start; the slot is freed (BR2.1, BR2.3)', async () => {
    const h = buildHarness();
    const booking = confirmedBooking({ startTime: monday(9), endTime: monday(10) });
    h.bookingRepo.store.set(booking.bookingId, booking);
    const result = await h.service.cancelBooking({
      requester: { userId: EMPLOYEE_1, role: 'employee' },
      bookingId: booking.bookingId,
      reason: 'Workshop moved',
    });
    expect(result.outcome).toBe('cancelled');
    expect(result.booking.status).toBe('cancelled');
    expect(result.booking.cancellationReason).toBe('Workshop moved');
    expect(h.auditEvents[0]?.eventType).toBe('BookingCancelled');
  });

  it('rejects an owner cancelling a meeting that already started with a 409 (BR2.1)', async () => {
    const h = buildHarness();
    const started = confirmedBooking({
      startTime: new Date(TEST_NOW.getTime() - 30 * 60_000),
      endTime: new Date(TEST_NOW.getTime() + 30 * 60_000),
    });
    h.bookingRepo.store.set(started.bookingId, started);
    await expect(
      h.service.cancelBooking({
        requester: { userId: EMPLOYEE_1, role: 'employee' },
        bookingId: started.bookingId,
      }),
    ).rejects.toBeInstanceOf(BookingAlreadyStartedError);
  });

  it('lets an admin cancel an in-progress booking (BR2.2)', async () => {
    const h = buildHarness();
    const started = confirmedBooking({
      startTime: new Date(TEST_NOW.getTime() - 30 * 60_000),
      endTime: new Date(TEST_NOW.getTime() + 30 * 60_000),
    });
    h.bookingRepo.store.set(started.bookingId, started);
    const result = await h.service.cancelBooking({
      requester: { userId: ADMIN_1, role: 'admin' },
      bookingId: started.bookingId,
    });
    expect(result.outcome).toBe('cancelled');
  });

  it('rejects a non-owner employee with a 403 (BR2.1)', async () => {
    const h = buildHarness();
    const booking = confirmedBooking({ startTime: monday(9), endTime: monday(10) });
    h.bookingRepo.store.set(booking.bookingId, booking);
    await expect(
      h.service.cancelBooking({
        requester: { userId: EMPLOYEE_2, role: 'employee' },
        bookingId: booking.bookingId,
      }),
    ).rejects.toBeInstanceOf(BookingForbiddenError);
  });

  it('confirms an already-cancelled booking idempotently without a second audit event (Workflow 2 step 4)', async () => {
    const h = buildHarness();
    const booking = {
      ...confirmedBooking({ startTime: monday(9), endTime: monday(10) }),
      status: 'cancelled' as const,
      cancellationReason: 'earlier',
    };
    h.bookingRepo.store.set(booking.bookingId, booking);
    const result = await h.service.cancelBooking({
      requester: { userId: EMPLOYEE_1, role: 'employee' },
      bookingId: booking.bookingId,
    });
    expect(result.outcome).toBe('already-cancelled');
    expect(h.auditEvents).toHaveLength(0);
    expect(h.bookingRepo.cancelCalls).toBe(0);
  });
});

describe('BookingService — list and detail (US4.2–US4.4)', () => {
  it('scopes an employee list to their own bookings (BR5.1)', async () => {
    const h = buildHarness();
    const own = confirmedBooking({ userId: EMPLOYEE_1, startTime: monday(9), endTime: monday(10) });
    const other = confirmedBooking({ userId: EMPLOYEE_2, startTime: monday(11), endTime: monday(12) });
    h.bookingRepo.store.set(own.bookingId, own);
    h.bookingRepo.store.set(other.bookingId, other);
    const page = await h.service.listBookings({
      requester: { userId: EMPLOYEE_1, role: 'employee' },
    });
    expect(page.total).toBe(1);
    expect(page.bookings[0]?.userId).toBe(EMPLOYEE_1);
  });

  it('rejects an employee cross-user filter with a 403 (BR5.1)', async () => {
    const h = buildHarness();
    await expect(
      h.service.listBookings({
        requester: { userId: EMPLOYEE_1, role: 'employee' },
        userId: EMPLOYEE_2,
      }),
    ).rejects.toBeInstanceOf(BookingForbiddenError);
  });

  it('clamps pageSize to 100 (BR5.1, SC-u4.2)', async () => {
    const h = buildHarness();
    await h.service.listBookings({
      requester: { userId: EMPLOYEE_1, role: 'employee' },
      page: 0,
      pageSize: 5000,
    });
    expect(h.bookingRepo.lastListParams).toMatchObject({ page: 1, pageSize: 100 });
  });

  it('hides a booking detail from a non-owner employee and returns 404 for unknown ids (BR5.2)', async () => {
    const h = buildHarness();
    const booking = confirmedBooking({ userId: EMPLOYEE_1, startTime: monday(9), endTime: monday(10) });
    h.bookingRepo.store.set(booking.bookingId, booking);
    await expect(
      h.service.getBooking({ requester: { userId: EMPLOYEE_2, role: 'employee' }, bookingId: booking.bookingId }),
    ).rejects.toBeInstanceOf(BookingForbiddenError);
    await expect(
      h.service.getBooking({ requester: { userId: EMPLOYEE_1, role: 'employee' }, bookingId: crypto.randomUUID() }),
    ).rejects.toBeInstanceOf(BookingNotFoundError);
  });
});
