import type { QueryExecutor } from './RoomRepository.js';
import type {
  BusinessHoursConfig,
  Holiday,
  RateLimitConfig,
} from '../entities/Config.js';

/**
 * Data access for the config singletons and the holiday calendar
 * (ConfigComponent, entities.md). All SQL is parameterized (NFR2.6); the
 * `ORDER BY` keys are fixed columns, never client-controlled. Methods accept
 * an optional {@link QueryExecutor} for transactional callers; when omitted,
 * the shared pool is used (D-1).
 */
export interface ConfigRepository {
  /** The singleton business-hours row; `null` only before the seed ran. */
  getBusinessHoursConfig(executor?: QueryExecutor): Promise<BusinessHoursConfig | null>;

  /** Upserts the singleton business-hours row and returns the stored value. */
  upsertBusinessHours(
    config: Omit<BusinessHoursConfig, 'configKey'>,
    executor?: QueryExecutor,
  ): Promise<BusinessHoursConfig>;

  /** All holidays ordered by date (BR4.3). */
  listHolidays(executor?: QueryExecutor): Promise<Holiday[]>;

  /** Holiday by calendar date; `null` when absent. */
  findHoliday(date: string, executor?: QueryExecutor): Promise<Holiday | null>;

  /** Inserts a holiday; a duplicate date surfaces as a conflict error. */
  insertHoliday(holiday: Holiday, executor?: QueryExecutor): Promise<Holiday>;

  /** Renames the holiday on `date`; `null` when the date is unknown. */
  updateHoliday(date: string, name: string, executor?: QueryExecutor): Promise<Holiday | null>;

  /** Deletes the holiday on `date`; `true` when a row was removed. */
  deleteHoliday(date: string, executor?: QueryExecutor): Promise<boolean>;

  /** The singleton rate-limit row; `null` only before the seed ran. */
  getRateLimitConfig(executor?: QueryExecutor): Promise<RateLimitConfig | null>;

  /** Upserts the singleton rate-limit row and returns the stored value. */
  upsertRateLimitConfig(
    config: Omit<RateLimitConfig, 'configKey'>,
    executor?: QueryExecutor,
  ): Promise<RateLimitConfig>;
}

/** Maps a `business_hours_config` row to the entity. */
export function mapBusinessHoursRow(row: Record<string, unknown>): BusinessHoursConfig {
  return {
    configKey: row['config_key'] as string,
    days: row['days'] as BusinessHoursConfig['days'],
    startTime: row['start_time'] as string,
    endTime: row['end_time'] as string,
    timezone: row['timezone'] as string,
  };
}

/** Maps a `holidays` row to the entity (`date` arrives as a `YYYY-MM-DD` string via pg). */
export function mapHolidayRow(row: Record<string, unknown>): Holiday {
  return {
    date: String(row['holiday_date']),
    name: row['name'] as string,
  };
}

/** Maps a `rate_limit_config` row to the entity. */
export function mapRateLimitRow(row: Record<string, unknown>): RateLimitConfig {
  return {
    configKey: row['config_key'] as string,
    requestsPerMinute: row['requests_per_minute'] as number,
    windowSeconds: row['window_seconds'] as number,
  };
}
