import type { Logger } from 'pino';
import type { ConfigRepository } from '../repositories/ConfigRepository.js';
import type {
  BusinessHoursConfig,
  Holiday,
  RateLimitConfig,
  WeekdayName,
} from '../entities/Config.js';
import { WEEKDAY_NAMES } from '../entities/Config.js';
import { ConfigValidationError } from '../errors/BookingErrors.js';

/** Performance design Q4: the config TTL — the only cached data in this unit. */
export const CONFIG_CACHE_TTL_MS = 60_000;

const HHMM_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const HOLIDATE_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const HOLIDAY_NAME_MAX_LENGTH = 200;

/** The cached snapshot: one lazy entry covering all three config reads (Q4). */
interface ConfigSnapshot {
  readonly businessHours: BusinessHoursConfig;
  readonly holidays: readonly Holiday[];
  readonly rateLimit: RateLimitConfig;
}

/**
 * ConfigService — ConfigComponent domain logic (FR3.4, FR6.1, BR4.2–BR4.4).
 *
 * Caching (performance design Q4): a single in-process TTL cache with a
 * 60 s TTL over the business-hours, holiday and rate-limit values. Admin
 * writes invalidate the cache explicitly, so the next read repopulates from
 * the database. Rooms and bookings are never cached here — staleness in
 * those would answer booking attempts that should be rejected.
 *
 * Validation: admin writes check the IANA timezone, the `HH:MM` window
 * (`end > start`) and the integer bounds before persisting; invalid values
 * are rejected with a 400-class {@link ConfigValidationError}.
 */
export class ConfigService {
  private snapshot: ConfigSnapshot | null = null;
  private snapshotAt = 0;
  private loading: Promise<ConfigSnapshot> | null = null;

  constructor(
    private readonly deps: {
      configRepository: ConfigRepository;
      /** Cache TTL in milliseconds; the production value is 60 s (Q4). */
      ttlMs?: number;
      /** Injected clock for TTL arithmetic (testability). */
      now?: () => number;
      logger?: Logger;
    },
  ) {}

  /** The active business-hours config (cache-aside, 60 s TTL). */
  async getBusinessHours(): Promise<BusinessHoursConfig> {
    return (await this.snapshot_()).businessHours;
  }

  /** The holiday calendar (cache-aside, 60 s TTL). */
  async getHolidays(): Promise<readonly Holiday[]> {
    return (await this.snapshot_()).holidays;
  }

  /** The active rate-limit settings (cache-aside, 60 s TTL). */
  async getRateLimit(): Promise<RateLimitConfig> {
    return (await this.snapshot_()).rateLimit;
  }

  /** Admin write (BR4.2): validates and upserts the singleton, then invalidates the cache. */
  async updateBusinessHours(input: {
    days: readonly WeekdayName[];
    startTime: string;
    endTime: string;
    timezone: string;
  }): Promise<BusinessHoursConfig> {
    this.validateBusinessHours(input);
    const stored = await this.deps.configRepository.upsertBusinessHours(input);
    this.invalidate();
    return stored;
  }

  /** Admin write (BR4.3): adds a holiday date, then invalidates the cache. */
  async addHoliday(holiday: Holiday): Promise<Holiday> {
    this.validateHoliday(holiday);
    const stored = await this.deps.configRepository.insertHoliday(holiday);
    this.invalidate();
    return stored;
  }

  /** Admin write (BR4.3): renames a holiday; 404 mapping happens upstream when `null`. */
  async updateHoliday(date: string, name: string): Promise<Holiday | null> {
    if (!HOLIDATE_DATE_PATTERN.test(date) || name.trim().length === 0 || name.length > HOLIDAY_NAME_MAX_LENGTH) {
      throw new ConfigValidationError('Holiday name must be 1-200 characters');
    }
    const stored = await this.deps.configRepository.updateHoliday(date, name);
    if (stored) {
      this.invalidate();
    }
    return stored;
  }

  /** Admin write (BR4.3): deletes a holiday date, then invalidates the cache. */
  async deleteHoliday(date: string): Promise<boolean> {
    const deleted = await this.deps.configRepository.deleteHoliday(date);
    if (deleted) {
      this.invalidate();
    }
    return deleted;
  }

  /** Admin write (BR4.4): updates the rate-limit singleton, then invalidates the cache. */
  async updateRateLimit(input: {
    requestsPerMinute: number;
    windowSeconds: number;
  }): Promise<RateLimitConfig> {
    if (
      !Number.isInteger(input.requestsPerMinute) ||
      input.requestsPerMinute < 1 ||
      !Number.isInteger(input.windowSeconds) ||
      input.windowSeconds < 1
    ) {
      throw new ConfigValidationError('Rate-limit values must be integers of at least 1');
    }
    const stored = await this.deps.configRepository.upsertRateLimitConfig(input);
    this.invalidate();
    return stored;
  }

  /** Explicit invalidation — called on every admin write (Q4). */
  invalidate(): void {
    this.snapshot = null;
    this.snapshotAt = 0;
  }

  private async snapshot_(): Promise<ConfigSnapshot> {
    const now = this.deps.now ?? (() => Date.now());
    const ttlMs = this.deps.ttlMs ?? CONFIG_CACHE_TTL_MS;
    if (this.snapshot && now() - this.snapshotAt < ttlMs) {
      return this.snapshot;
    }
    if (!this.loading) {
      this.loading = this.load();
    }
    try {
      return await this.loading;
    } finally {
      this.loading = null;
    }
  }

  private async load(): Promise<ConfigSnapshot> {
    const businessHours = await this.deps.configRepository.getBusinessHoursConfig();
    if (!businessHours) {
      throw new Error('Business hours configuration is missing (seed was not applied)');
    }
    const rateLimit = await this.deps.configRepository.getRateLimitConfig();
    if (!rateLimit) {
      throw new Error('Rate limit configuration is missing (seed was not applied)');
    }
    const holidays = await this.deps.configRepository.listHolidays();
    const snapshot: ConfigSnapshot = { businessHours, holidays, rateLimit };
    this.snapshot = snapshot;
    this.snapshotAt = (this.deps.now ?? (() => Date.now()))();
    return snapshot;
  }

  private validateBusinessHours(input: {
    days: readonly WeekdayName[];
    startTime: string;
    endTime: string;
    timezone: string;
  }): void {
    if (!Array.isArray(input.days) || input.days.length === 0) {
      throw new ConfigValidationError('At least one business day is required');
    }
    for (const day of input.days) {
      if (!(WEEKDAY_NAMES as readonly string[]).includes(day)) {
        throw new ConfigValidationError(`Unknown business day: ${day}`);
      }
    }
    if (!HHMM_PATTERN.test(input.startTime) || !HHMM_PATTERN.test(input.endTime)) {
      throw new ConfigValidationError('Business hours must use the HH:MM format');
    }
    if (input.endTime <= input.startTime) {
      throw new ConfigValidationError('Business hours end must be after the start');
    }
    try {
      new Intl.DateTimeFormat('en-GB', { timeZone: input.timezone });
    } catch {
      throw new ConfigValidationError(`Unknown IANA timezone: ${input.timezone}`);
    }
  }

  private validateHoliday(holiday: Holiday): void {
    if (!HOLIDATE_DATE_PATTERN.test(holiday.date)) {
      throw new ConfigValidationError('Holiday date must use the YYYY-MM-DD format');
    }
    if (holiday.name.trim().length === 0 || holiday.name.length > HOLIDAY_NAME_MAX_LENGTH) {
      throw new ConfigValidationError('Holiday name must be 1-200 characters');
    }
  }
}
