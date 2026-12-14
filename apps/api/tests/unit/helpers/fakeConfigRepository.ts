import type {
  ConfigRepository,
} from '../../../src/domain/repositories/ConfigRepository.js';
import type { QueryExecutor } from '../../../src/domain/repositories/RoomRepository.js';
import type {
  BusinessHoursConfig,
  Holiday,
  RateLimitConfig,
} from '../../../src/domain/entities/Config.js';
import {
  testBusinessHours,
  testRateLimit,
} from '../../fixtures/bookings.js';

/**
 * In-memory ConfigRepository fake seeded with the entities.md defaults — the
 * same singleton shapes the migration seeds in PostgreSQL.
 */
export class FakeConfigRepository implements ConfigRepository {
  businessHours: BusinessHoursConfig = testBusinessHours;
  rateLimit: RateLimitConfig = testRateLimit;
  holidays = new Map<string, Holiday>();

  async getBusinessHoursConfig(_executor?: QueryExecutor): Promise<BusinessHoursConfig | null> {
    return this.businessHours;
  }

  async upsertBusinessHours(
    config: Omit<BusinessHoursConfig, 'configKey'>,
    _executor?: QueryExecutor,
  ): Promise<BusinessHoursConfig> {
    this.businessHours = { configKey: 'business-hours', ...config };
    return this.businessHours;
  }

  async listHolidays(_executor?: QueryExecutor): Promise<Holiday[]> {
    return [...this.holidays.values()].sort((a, b) => a.date.localeCompare(b.date));
  }

  async findHoliday(date: string, _executor?: QueryExecutor): Promise<Holiday | null> {
    return this.holidays.get(date) ?? null;
  }

  async insertHoliday(holiday: Holiday, _executor?: QueryExecutor): Promise<Holiday> {
    this.holidays.set(holiday.date, holiday);
    return holiday;
  }

  async updateHoliday(
    date: string,
    name: string,
    _executor?: QueryExecutor,
  ): Promise<Holiday | null> {
    const existing = this.holidays.get(date);
    if (!existing) {
      return null;
    }
    const updated = { ...existing, name };
    this.holidays.set(date, updated);
    return updated;
  }

  async deleteHoliday(date: string, _executor?: QueryExecutor): Promise<boolean> {
    return this.holidays.delete(date);
  }

  async getRateLimitConfig(_executor?: QueryExecutor): Promise<RateLimitConfig | null> {
    return this.rateLimit;
  }

  async upsertRateLimitConfig(
    config: Omit<RateLimitConfig, 'configKey'>,
    _executor?: QueryExecutor,
  ): Promise<RateLimitConfig> {
    this.rateLimit = { configKey: 'rate-limit', ...config };
    return this.rateLimit;
  }
}
