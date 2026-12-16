import { z } from 'zod';

/**
 * Request schemas for the booking/availability endpoints (NFR2.6 boundary
 * validation, SEC-u4.3): UUID identifiers, minute-precision UTC timestamps,
 * clamped pagination. The 400 body lists the validation errors via the shared
 * error handler's ZodError mapping.
 */

const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 20;

/** Minute-precision UTC timestamp (entities.md): whole minutes, `Z`-suffixed ISO. */
export const minutePrecisionDatetime = z
  .string()
  .regex(
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00(\.\d{3})?Z$/,
    'must be a minute-precision UTC timestamp (YYYY-MM-DDTHH:MM:00Z)',
  )
  .refine((value) => !Number.isNaN(Date.parse(value)), 'must be a valid timestamp');

/** POST /bookings body (Workflow 1). */
export const bookingCreateRequestSchema = z.object({
  roomId: z.string().uuid('roomId must be a UUID'),
  startTime: minutePrecisionDatetime,
  endTime: minutePrecisionDatetime,
});

export type BookingCreateRequest = z.infer<typeof bookingCreateRequestSchema>;

/** DELETE /bookings/{id} body — optional, carries the immutable reason (BR2.4). */
export const cancelBookingRequestSchema = z.object({
  reason: z.string().max(500, 'reason must be at most 500 characters'),
});

export type CancelBookingRequest = z.infer<typeof cancelBookingRequestSchema>;

/** `Idempotency-Key` request header (Contract 7 parameter, BR1.5). */
export const idempotencyKeyHeaderSchema = z
  .string()
  .uuid('Idempotency-Key must be a UUID');

/** GET /rooms/availability query (Workflow 3). */
export const availabilityQuerySchema = z.object({
  start: minutePrecisionDatetime,
  end: minutePrecisionDatetime,
});

export type AvailabilityQuery = z.infer<typeof availabilityQuerySchema>;

/** GET /bookings query — pagination plus the admin-only user filter (BR5.1). */
export const bookingListQuerySchema = z
  .object({
    // User identity is AuthUnit's TEXT employee_id (e.g. "emp-001"), not a UUID.
    userId: z.string().min(1).optional(),
    page: z.coerce.number().int().min(1).optional(),
    pageSize: z.coerce.number().int().min(1).optional(),
  })
  .partial();

export type BookingListQuery = z.infer<typeof bookingListQuerySchema>;

/**
 * Pagination clamp (BR5.1, SC-u4.2): `page` ≥ 1 defaulting to 1, `pageSize`
 * clamped to 100 and defaulting to 20.
 */
export function parseBookingPagination(query: {
  page?: number | undefined;
  pageSize?: number | undefined;
}): {
  page: number;
  pageSize: number;
} {
  const page = Math.max(Math.trunc(query.page ?? DEFAULT_PAGE), 1);
  const pageSize = Math.min(
    Math.max(Math.trunc(query.pageSize ?? DEFAULT_PAGE_SIZE), 1),
    MAX_PAGE_SIZE,
  );
  return { page, pageSize };
}
