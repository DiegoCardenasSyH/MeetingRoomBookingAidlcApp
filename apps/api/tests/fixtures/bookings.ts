import type { Booking } from '../../src/domain/entities/Booking.js';
import type {
  BusinessHoursConfig,
  Holiday,
  RateLimitConfig,
} from '../../src/domain/entities/Config.js';

/**
 * Shared fixtures for the u4-booking tests (unit-test-instructions test-data
 * management). All booking times sit on a future Monday 2027-01-04, a
 * business day under the seeded default config (Mon–Fri 08:00–18:00 UTC).
 */

export const TEST_NOW = new Date(Date.UTC(2026, 11, 14, 12, 0)); // 2026-12-14 12:00 UTC

export const ROOM_A = '11111111-1111-4111-8111-111111111111';
export const ROOM_B = '12121212-1212-4121-8121-121212121212';
export const EMPLOYEE_1 = '22222222-2222-4222-8222-222222222222';
export const EMPLOYEE_2 = '23232323-2323-4232-8232-232323232323';
export const ADMIN_1 = '24242424-2424-4242-8242-242424242424';

/** Monday 2027-01-04 at the given UTC hour. */
export function monday(hour: number, minute = 0): Date {
  return new Date(Date.UTC(2027, 0, 4, hour, minute));
}

/** Saturday 2027-01-09 — a non-business day under the default config. */
export function saturday(hour: number, minute = 0): Date {
  return new Date(Date.UTC(2027, 0, 9, hour, minute));
}

export const testBusinessHours: BusinessHoursConfig = {
  configKey: 'business-hours',
  days: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
  startTime: '08:00',
  endTime: '18:00',
  timezone: 'UTC',
};

export const testRateLimit: RateLimitConfig = {
  configKey: 'rate-limit',
  requestsPerMinute: 10,
  windowSeconds: 60,
};

export function testHolidays(): Holiday[] {
  return [];
}

export function confirmedBooking(params: {
  bookingId?: string;
  roomId?: string;
  userId?: string;
  startTime: Date;
  endTime: Date;
}): Booking {
  return {
    bookingId: params.bookingId ?? crypto.randomUUID(),
    roomId: params.roomId ?? ROOM_A,
    userId: params.userId ?? EMPLOYEE_1,
    startTime: params.startTime,
    endTime: params.endTime,
    status: 'confirmed',
    idempotencyKey: crypto.randomUUID(),
    cancellationReason: null,
    createdAt: new Date(TEST_NOW.getTime() - 60_000),
  };
}
