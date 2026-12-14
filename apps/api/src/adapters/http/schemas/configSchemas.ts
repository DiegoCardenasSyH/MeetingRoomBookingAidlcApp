import { z } from 'zod';

/**
 * Request schemas for the configuration endpoints (US6.1, BR4.2–BR4.4,
 * SEC-u4.3): weekday names, `HH:MM` window, IANA timezone, holiday shape and
 * the integer rate-limit bounds.
 */

/** Weekday names accepted by the business-hours config (entities.md). */
export const weekdaySchema = z.enum([
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
]);

const HHMM_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** A valid IANA timezone identifier (checked against the platform's Intl database). */
export const ianaTimezone = z.string().refine(
  (value) => {
    try {
      new Intl.DateTimeFormat('en-GB', { timeZone: value });
      return true;
    } catch {
      return false;
    }
  },
  'must be a valid IANA timezone',
);

/** PUT /config/business-hours body (BR4.2). */
export const businessHoursRequestSchema = z
  .object({
    days: z.array(weekdaySchema).min(1, 'at least one business day is required'),
    startTime: z.string().regex(HHMM_PATTERN, 'must use the HH:MM format'),
    endTime: z.string().regex(HHMM_PATTERN, 'must use the HH:MM format'),
    timezone: ianaTimezone,
  })
  .refine((value) => value.endTime > value.startTime, {
    message: 'endTime must be after startTime',
    path: ['endTime'],
  });

export type BusinessHoursRequest = z.infer<typeof businessHoursRequestSchema>;

/** POST /config/business-hours/holidays body (BR4.3). */
export const holidayCreateSchema = z.object({
  date: z.string().regex(DATE_PATTERN, 'must use the YYYY-MM-DD format'),
  name: z.string().trim().min(1, 'name must be non-empty').max(200),
});

export type HolidayCreateRequest = z.infer<typeof holidayCreateSchema>;

/** PUT /config/business-hours/holidays body — rename only. */
export const holidayUpdateSchema = z.object({
  name: z.string().trim().min(1, 'name must be non-empty').max(200),
});

export type HolidayUpdateRequest = z.infer<typeof holidayUpdateSchema>;

/** PUT /config/rate-limit body (BR4.4). */
export const rateLimitRequestSchema = z.object({
  requestsPerMinute: z.number().int().min(1),
  windowSeconds: z.number().int().min(1),
});

export type RateLimitRequest = z.infer<typeof rateLimitRequestSchema>;

/** The `date` query parameter of the holiday PUT/DELETE endpoints. */
export const holidayDateQuerySchema = z.object({
  date: z.string().regex(DATE_PATTERN, 'must use the YYYY-MM-DD format'),
});
