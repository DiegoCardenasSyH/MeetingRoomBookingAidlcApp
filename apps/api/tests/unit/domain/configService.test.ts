import { describe, expect, it } from 'vitest';
import { ConfigService } from '../../../src/domain/services/ConfigService.js';
import { ConfigValidationError } from '../../../src/domain/errors/BookingErrors.js';
import { FakeConfigRepository } from '../helpers/fakeConfigRepository.js';
import { TEST_NOW, testBusinessHours, testRateLimit } from '../../fixtures/bookings.js';

/**
 * ConfigService unit tests (plan Step 8, US6.1, BR4.2, BR4.4, Q4). The
 * repository is the in-memory fake; the TTL cache and admin-write validation
 * are what is under test.
 */

function build(ttlMs?: number) {
  const configRepo = new FakeConfigRepository();
  const configService = new ConfigService({
    configRepository: configRepo,
    ...(ttlMs !== undefined ? { ttlMs } : {}),
    now: () => TEST_NOW.getTime(),
  });
  return { configRepo, configService };
}

describe('ConfigService (US6.1)', () => {
  it('serves the seeded defaults through the cache (FR3.4, FR6.1)', async () => {
    const { configService } = build();
    expect(await configService.getBusinessHours()).toEqual(testBusinessHours);
    expect(await configService.getRateLimit()).toEqual(testRateLimit);
    expect(await configService.getHolidays()).toEqual([]);
  });

  it('rejects an admin write with an invalid IANA timezone as a 400 (BR4.2)', async () => {
    const { configRepo, configService } = build();
    await expect(
      configService.updateBusinessHours({
        days: ['monday'],
        startTime: '08:00',
        endTime: '18:00',
        timezone: 'Not/AZone',
      }),
    ).rejects.toBeInstanceOf(ConfigValidationError);
    expect(configRepo.businessHours).toEqual(testBusinessHours);
  });

  it('rejects an admin write whose window ends before it starts (BR4.2)', async () => {
    const { configService } = build();
    await expect(
      configService.updateBusinessHours({
        days: ['monday'],
        startTime: '18:00',
        endTime: '08:00',
        timezone: 'UTC',
      }),
    ).rejects.toBeInstanceOf(ConfigValidationError);
  });

  it('rejects non-positive rate-limit values (BR4.4)', async () => {
    const { configService } = build();
    await expect(
      configService.updateRateLimit({ requestsPerMinute: 0, windowSeconds: 60 }),
    ).rejects.toBeInstanceOf(ConfigValidationError);
  });

  it('invalidates the cache on every admin write — the next read sees the new value (Q4)', async () => {
    const { configService } = build(3_600_000); // long TTL: only invalidation can refresh
    expect((await configService.getBusinessHours()).startTime).toBe('08:00');
    await configService.updateBusinessHours({
      days: ['monday', 'tuesday'],
      startTime: '09:00',
      endTime: '17:00',
      timezone: 'Europe/Madrid',
    });
    const refreshed = await configService.getBusinessHours();
    expect(refreshed.startTime).toBe('09:00');
    expect(refreshed.timezone).toBe('Europe/Madrid');

    await configService.addHoliday({ date: '2027-01-04', name: 'Workshop holiday' });
    expect(await configService.getHolidays()).toEqual([
      { date: '2027-01-04', name: 'Workshop holiday' },
    ]);

    await configService.updateRateLimit({ requestsPerMinute: 20, windowSeconds: 30 });
    expect((await configService.getRateLimit()).requestsPerMinute).toBe(20);

    await configService.deleteHoliday('2027-01-04');
    expect(await configService.getHolidays()).toEqual([]);
  });
});
