import { z } from 'zod';

/**
 * Request schemas for the room endpoints (NFR2.11: validation at the system
 * boundary; BR2.7 field limits; NFR2.11.2 pagination bounds).
 */

const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 20;

/** BR2.7 field limits — the complete validation set (Q5). Values are trimmed. */
export const roomFieldsSchema = {
  name: z.string().trim().min(1, 'name must be non-empty').max(100),
  capacity: z
    .number()
    .int('capacity must be an integer')
    .min(1, 'capacity must be between 1 and 1000')
    .max(1000, 'capacity must be between 1 and 1000'),
  location: z.string().trim().min(1, 'location must be non-empty').max(200),
};

/** WF2.3: POST /rooms body — name, capacity, location. */
export const roomCreateRequestSchema = z.object(roomFieldsSchema);

export type RoomCreateRequest = z.infer<typeof roomCreateRequestSchema>;

/** WF2.4: PUT /rooms/{roomId} body — any subset of the fields plus status (Q2 re-activation). */
export const roomUpdateRequestSchema = z
  .object({
    ...roomFieldsSchema,
    status: z.enum(['active', 'deactivated']),
  })
  .partial();

export type RoomUpdateRequest = z.infer<typeof roomUpdateRequestSchema>;

/**
 * WF2.1 pagination (NFR2.11.2): `page` ≥ 1 with fallback to the default when
 * non-numeric or below 1; `pageSize` clamped to 100. No request parameter can
 * drive unbounded resource use.
 */
export function parseRoomPagination(query: Record<string, unknown>): {
  page: number;
  pageSize: number;
} {
  const rawPage = Number(query['page']);
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : DEFAULT_PAGE;
  const rawPageSize = Number(query['pageSize']);
  const pageSize = Number.isInteger(rawPageSize) && rawPageSize >= 1
    ? Math.min(rawPageSize, MAX_PAGE_SIZE)
    : DEFAULT_PAGE_SIZE;
  return { page, pageSize };
}
