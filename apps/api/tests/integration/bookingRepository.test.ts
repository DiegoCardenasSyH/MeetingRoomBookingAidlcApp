import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { startIntegrationDb, type IntegrationDb } from './helpers/db.js';
import { PgBookingRepository } from '../../src/adapters/db/repositories/PgBookingRepository.js';
import { PgConfigRepository } from '../../src/adapters/db/repositories/PgConfigRepository.js';
import {
  BookingOverlapError,
  IdempotencyKeyConflictError,
} from '../../src/domain/errors/BookingErrors.js';

/**
 * Booking repository tests (plan Step 6, NFR2.6, BR2.4, BR5.1, SC-u4.2)
 * against real PostgreSQL via Testcontainers — no query mocking.
 */

const ROOM_A = '11111111-1111-4111-8111-111111111111';
const USER_1 = '22222222-2222-4222-8222-222222222222';
const USER_2 = '25222222-2222-4222-8222-252222222222';

/** A future Monday 2027-01-04 (a business day under the seeded default config). */
const MON_09 = new Date(Date.UTC(2027, 0, 4, 9));
const MON_10 = new Date(Date.UTC(2027, 0, 4, 10));
const MON_11 = new Date(Date.UTC(2027, 0, 4, 11));

let db: IntegrationDb;
let bookings: PgBookingRepository;
let configs: PgConfigRepository;

beforeAll(async () => {
  db = await startIntegrationDb();
  const pool = new Pool({ ...db.connectionParams, max: 2 });
  bookings = new PgBookingRepository(pool);
  configs = new PgConfigRepository(pool);
});

afterAll(async () => {
  await db.teardown();
});

beforeEach(async () => {
  await db.client.query('TRUNCATE bookings, holidays RESTART IDENTITY CASCADE;');
});

describe('PgBookingRepository', () => {
  it('inserts and finds a booking round-trip (NFR2.6)', async () => {
    const inserted = await bookings.insertBooking({
      roomId: ROOM_A,
      userId: USER_1,
      startTime: MON_09,
      endTime: MON_10,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(inserted.status).toBe('confirmed');
    expect(inserted.cancellationReason).toBeNull();

    const found = await bookings.findById(inserted.bookingId);
    expect(found).toEqual(inserted);
  });

  it('finds a booking by its idempotency key (BR1.5)', async () => {
    const key = crypto.randomUUID();
    const inserted = await bookings.insertBooking({
      roomId: ROOM_A,
      userId: USER_1,
      startTime: MON_09,
      endTime: MON_10,
      idempotencyKey: key,
    });
    const found = await bookings.findByIdempotencyKey(key);
    expect(found?.bookingId).toBe(inserted.bookingId);
    expect(await bookings.findByIdempotencyKey(crypto.randomUUID())).toBeNull();
  });

  it('cancels with a reason that stays immutable on re-cancel (BR2.4)', async () => {
    const inserted = await bookings.insertBooking({
      roomId: ROOM_A,
      userId: USER_1,
      startTime: MON_09,
      endTime: MON_10,
      idempotencyKey: crypto.randomUUID(),
    });
    const cancelled = await bookings.cancelBooking(inserted.bookingId, 'workshop ended early');
    expect(cancelled?.status).toBe('cancelled');
    expect(cancelled?.cancellationReason).toBe('workshop ended early');

    const recancelled = await bookings.cancelBooking(inserted.bookingId, 'a different reason');
    expect(recancelled?.cancellationReason).toBe('workshop ended early');
  });

  it('maps the exclusion constraint to BookingOverlapError and the unique key to IdempotencyKeyConflictError (BR1.3, BR1.5)', async () => {
    const key = crypto.randomUUID();
    await bookings.insertBooking({
      roomId: ROOM_A,
      userId: USER_1,
      startTime: MON_09,
      endTime: MON_10,
      idempotencyKey: key,
    });
    await expect(
      bookings.insertBooking({
        roomId: ROOM_A,
        userId: USER_1,
        startTime: MON_09,
        endTime: MON_10,
        idempotencyKey: crypto.randomUUID(),
      }),
    ).rejects.toBeInstanceOf(BookingOverlapError);
    await expect(
      bookings.insertBooking({
        roomId: ROOM_A,
        userId: USER_1,
        startTime: MON_11,
        endTime: new Date(MON_11.getTime() + 3_600_000),
        idempotencyKey: key,
      }),
    ).rejects.toBeInstanceOf(IdempotencyKeyConflictError);
  });

  it('lists owner-scoped for employees and all/filtered for admins, with pagination clamped to 100 (BR5.1, SC-u4.2)', async () => {
    for (let i = 0; i < 3; i += 1) {
      await bookings.insertBooking({
        roomId: ROOM_A,
        userId: USER_1,
        startTime: new Date(MON_09.getTime() + i * 3_600_000),
        endTime: new Date(MON_10.getTime() + i * 3_600_000),
        idempotencyKey: crypto.randomUUID(),
      });
    }
    await bookings.insertBooking({
      roomId: ROOM_A,
      userId: USER_2,
      startTime: new Date(MON_09.getTime() + 10 * 3_600_000),
      endTime: new Date(MON_10.getTime() + 10 * 3_600_000),
      idempotencyKey: crypto.randomUUID(),
    });

    const ownerScope = await bookings.listBookings({ userId: USER_1, page: 1, pageSize: 20 });
    expect(ownerScope.total).toBe(3);
    expect(ownerScope.bookings.every((b) => b.userId === USER_1)).toBe(true);

    const adminAll = await bookings.listBookings({ userId: null, page: 1, pageSize: 20 });
    expect(adminAll.total).toBe(4);

    const adminFiltered = await bookings.listBookings({
      userId: null,
      filterUserId: USER_2,
      page: 1,
      pageSize: 20,
    });
    expect(adminFiltered.total).toBe(1);
    expect(adminFiltered.bookings[0]?.userId).toBe(USER_2);

    const clamped = await bookings.listBookings({ userId: null, page: 1, pageSize: 1000 });
    expect(clamped.bookings).toHaveLength(4);
    expect(await bookings.countBookings({ userId: null })).toBe(4);
  });
});

describe('PgConfigRepository', () => {
  it('round-trips the business-hours singleton upsert (BR4.2)', async () => {
    const seeded = await configs.getBusinessHoursConfig();
    expect(seeded?.days).toEqual(['monday', 'tuesday', 'wednesday', 'thursday', 'friday']);

    const updated = await configs.upsertBusinessHours({
      days: ['saturday'],
      startTime: '09:00',
      endTime: '13:00',
      timezone: 'Europe/Madrid',
    });
    expect(updated.configKey).toBe('business-hours');
    expect(updated.days).toEqual(['saturday']);
    expect((await configs.getBusinessHoursConfig())?.startTime).toBe('09:00');
  });

  it('performs holiday CRUD (BR4.3)', async () => {
    await configs.insertHoliday({ date: '2027-01-04', name: 'Workshop holiday' });
    expect(await configs.findHoliday('2027-01-04')).toEqual({
      date: '2027-01-04',
      name: 'Workshop holiday',
    });

    const renamed = await configs.updateHoliday('2027-01-04', 'Renamed holiday');
    expect(renamed?.name).toBe('Renamed holiday');
    expect(await configs.updateHoliday('2030-01-01', 'Nothing')).toBeNull();
    expect(await configs.listHolidays()).toHaveLength(1);

    expect(await configs.deleteHoliday('2027-01-04')).toBe(true);
    expect(await configs.deleteHoliday('2027-01-04')).toBe(false);
    expect(await configs.listHolidays()).toHaveLength(0);
  });

  it('round-trips the rate-limit singleton upsert (BR4.4)', async () => {
    const seeded = await configs.getRateLimitConfig();
    expect(seeded).toEqual({
      configKey: 'rate-limit',
      requestsPerMinute: 10,
      windowSeconds: 60,
    });

    const updated = await configs.upsertRateLimitConfig({
      requestsPerMinute: 20,
      windowSeconds: 30,
    });
    expect(updated.requestsPerMinute).toBe(20);
    expect((await configs.getRateLimitConfig())?.windowSeconds).toBe(30);
  });
});
