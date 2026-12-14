import type { Pool } from 'pg';
import type {
  ConfigRepository,
} from '../../../domain/repositories/ConfigRepository.js';
import {
  mapBusinessHoursRow,
  mapHolidayRow,
  mapRateLimitRow,
} from '../../../domain/repositories/ConfigRepository.js';
import type { QueryExecutor } from '../../../domain/repositories/RoomRepository.js';
import type {
  BusinessHoursConfig,
  Holiday,
  RateLimitConfig,
} from '../../../domain/entities/Config.js';

/** Singleton keys fixed by entities.md. */
const BUSINESS_HOURS_KEY = 'business-hours';
const RATE_LIMIT_KEY = 'rate-limit';

/**
 * PostgreSQL implementation of {@link ConfigRepository}. Every statement is
 * parameterized (NFR2.6). The config singletons are addressed by their fixed
 * keys; day lists are stored as `text[]`. Methods accept an optional executor
 * for transactional callers; when omitted, the shared pool is used (D-1).
 */
export class PgConfigRepository implements ConfigRepository {
  constructor(private readonly pool: Pool) {}

  async getBusinessHoursConfig(
    executor?: QueryExecutor,
  ): Promise<BusinessHoursConfig | null> {
    const db = executor ?? this.pool;
    const result = await db.query(
      `SELECT config_key, days, start_time, end_time, timezone
       FROM business_hours_config
       WHERE config_key = $1
       LIMIT 1;`,
      [BUSINESS_HOURS_KEY],
    );
    const row = result.rows[0];
    return row ? mapBusinessHoursRow(row) : null;
  }

  async upsertBusinessHours(
    config: Omit<BusinessHoursConfig, 'configKey'>,
    executor?: QueryExecutor,
  ): Promise<BusinessHoursConfig> {
    const db = executor ?? this.pool;
    const result = await db.query(
      `INSERT INTO business_hours_config (config_key, days, start_time, end_time, timezone)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (config_key) DO UPDATE
         SET days = EXCLUDED.days,
             start_time = EXCLUDED.start_time,
             end_time = EXCLUDED.end_time,
             timezone = EXCLUDED.timezone
       RETURNING config_key, days, start_time, end_time, timezone;`,
      [BUSINESS_HOURS_KEY, [...config.days], config.startTime, config.endTime, config.timezone],
    );
    return mapBusinessHoursRow(result.rows[0] as Record<string, unknown>);
  }

  async listHolidays(executor?: QueryExecutor): Promise<Holiday[]> {
    const db = executor ?? this.pool;
    const result = await db.query(
      `SELECT holiday_date::text AS holiday_date, name
       FROM holidays
       ORDER BY holiday_date;`,
    );
    return result.rows.map((row) => mapHolidayRow(row));
  }

  async findHoliday(date: string, executor?: QueryExecutor): Promise<Holiday | null> {
    const db = executor ?? this.pool;
    const result = await db.query(
      'SELECT holiday_date::text AS holiday_date, name FROM holidays WHERE holiday_date = $1 LIMIT 1;',
      [date],
    );
    const row = result.rows[0];
    return row ? mapHolidayRow(row) : null;
  }

  async insertHoliday(holiday: Holiday, executor?: QueryExecutor): Promise<Holiday> {
    const db = executor ?? this.pool;
    const result = await db.query(
      `INSERT INTO holidays (holiday_date, name)
       VALUES ($1, $2)
       ON CONFLICT (holiday_date) DO UPDATE SET name = EXCLUDED.name
       RETURNING holiday_date::text AS holiday_date, name;`,
      [holiday.date, holiday.name],
    );
    return mapHolidayRow(result.rows[0] as Record<string, unknown>);
  }

  async updateHoliday(
    date: string,
    name: string,
    executor?: QueryExecutor,
  ): Promise<Holiday | null> {
    const db = executor ?? this.pool;
    const result = await db.query(
      `UPDATE holidays SET name = $2
       WHERE holiday_date = $1
       RETURNING holiday_date::text AS holiday_date, name;`,
      [date, name],
    );
    const row = result.rows[0];
    return row ? mapHolidayRow(row) : null;
  }

  async deleteHoliday(date: string, executor?: QueryExecutor): Promise<boolean> {
    const db = executor ?? this.pool;
    const result = await db.query('DELETE FROM holidays WHERE holiday_date = $1;', [date]);
    return (result.rowCount ?? 0) > 0;
  }

  async getRateLimitConfig(executor?: QueryExecutor): Promise<RateLimitConfig | null> {
    const db = executor ?? this.pool;
    const result = await db.query(
      `SELECT config_key, requests_per_minute, window_seconds
       FROM rate_limit_config
       WHERE config_key = $1
       LIMIT 1;`,
      [RATE_LIMIT_KEY],
    );
    const row = result.rows[0];
    return row ? mapRateLimitRow(row) : null;
  }

  async upsertRateLimitConfig(
    config: Omit<RateLimitConfig, 'configKey'>,
    executor?: QueryExecutor,
  ): Promise<RateLimitConfig> {
    const db = executor ?? this.pool;
    const result = await db.query(
      `INSERT INTO rate_limit_config (config_key, requests_per_minute, window_seconds)
       VALUES ($1, $2, $3)
       ON CONFLICT (config_key) DO UPDATE
         SET requests_per_minute = EXCLUDED.requests_per_minute,
             window_seconds = EXCLUDED.window_seconds
       RETURNING config_key, requests_per_minute, window_seconds;`,
      [RATE_LIMIT_KEY, config.requestsPerMinute, config.windowSeconds],
    );
    return mapRateLimitRow(result.rows[0] as Record<string, unknown>);
  }
}
