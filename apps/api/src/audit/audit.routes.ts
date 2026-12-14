import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import type { Logger } from 'pino';
import { z } from 'zod';
import type { AuthServiceV1 } from '../domain/contracts/AuthServiceV1.js';
import { createAuthMiddleware } from '../adapters/http/middleware/authMiddleware.js';
import { selectAuditRows, type AuditFilters } from './audit.repository.js';
import { mapAuditRow } from './audit.mapper.js';

/**
 * Dependencies the audit route layer needs, injected from the composition
 * root (app.ts route registration — the plan's only shared file touchpoint).
 */
export interface AuditRouteDependencies {
  /** Contract 6 — `AuthServiceV1.validateToken` guards the admin-only surface. */
  authService: AuthServiceV1;
  /** The monolith's shared connection pool (no dedicated audit pool — Q6=A). */
  pool: Pool;
  /** The monolith's structured logger (pino) for the `audit_query` line. */
  logger: Logger;
  /** Name of the audit table (module configuration `AUDIT_LOG_TABLE`). */
  auditTableName: string;
}

/**
 * Query-parameter contract for GET /audit (Contract 7 `/audit`): optional
 * AND-combined filters (BR2.2), paging with defaults (BR2.1 — page 1,
 * pageSize 50). Validation happens here, before any database call (NFR2.7).
 */
const auditQuerySchema = z.object({
  action: z.enum(['BookingCreated', 'BookingCancelled']).optional(),
  userId: z.string().min(1).optional(),
  roomId: z.string().min(1).optional(),
  startDate: z.string().date().optional(),
  endDate: z.string().date().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().default(50),
});

function problemDetails(
  request: FastifyRequest,
  status: number,
  title: string,
  detail: string,
): Record<string, unknown> {
  return {
    type: `https://meeting-room-booking.example.com/errors/${title
      .toLowerCase()
      .replace(/\s+/g, '-')}`,
    title,
    status,
    detail,
    instance: request.url || '/',
  };
}

async function replyProblem(
  request: FastifyRequest,
  reply: FastifyReply,
  status: number,
  title: string,
  detail: string,
): Promise<void> {
  await reply
    .status(status)
    .type('application/problem+json')
    .send(problemDetails(request, status, title, detail));
}

/**
 * GET /audit — the admin-only audit query (FR6.3, WF3).
 *
 * 1. Authentication: `AuthServiceV1.validateToken` (Contract 6) via the
 *    shared auth middleware; invalid/missing token → 401 RFC 7807 with a
 *    generic detail (NFR2.1, NFR2.8).
 * 2. Authorization: role must be `admin`; an employee token → 403 problem
 *    detail (BR1.5, AC5.3.3, NFR2.2).
 * 3. Validation: `action` enum, positive numeric paging, ISO date bounds —
 *    anything else → 400 problem detail with a generic detail (BR2.1,
 *    NFR2.7, NFR2.8).
 * 4. The query runs on one client from the monolith's shared pool (no
 *    dedicated audit pool — Q6=A), released in `finally`.
 * 5. Rows map to Contract 7 `AuditLogEntry` shapes; an empty result is a
 *    200 with an empty `entries` array (WF3 step 7).
 * 6. Every request emits the `audit_query` structured line
 *    (observability-design.md, NFR4.2).
 */
export function registerAuditRoutes(app: FastifyInstance, deps: AuditRouteDependencies): void {
  app.get(
    '/audit',
    {
      preHandler: createAuthMiddleware(deps.authService),
    },
    async (request, reply) => {
      const startedAt = Date.now();
      const user = request.user;

      if (!user || user.role !== 'admin') {
        await replyProblem(request, reply, 403, 'Forbidden', 'Admin access required');
        return;
      }

      const parsed = auditQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        await replyProblem(request, reply, 400, 'Bad Request', 'Invalid query parameters');
        return;
      }
      const query = parsed.data;

      // Build the filter set without `undefined` values (exactOptionalPropertyTypes):
      // an absent filter removes no rows (BR2.2).
      const filters: AuditFilters = {};
      if (query.action !== undefined) {
        filters.action = query.action;
      }
      if (query.userId !== undefined) {
        filters.userId = query.userId;
      }
      if (query.roomId !== undefined) {
        filters.roomId = query.roomId;
      }
      if (query.startDate !== undefined) {
        filters.startDate = query.startDate;
      }
      if (query.endDate !== undefined) {
        filters.endDate = query.endDate;
      }

      const client = await deps.pool.connect();
      try {
        const result = await selectAuditRows(
          client,
          filters,
          { page: query.page, pageSize: query.pageSize },
          deps.auditTableName,
        );

        deps.logger.info({
          signal: 'audit_query',
          filters: {
            action: query.action ?? null,
            user_id: query.userId ?? null,
            room_id: query.roomId ?? null,
            start_date: query.startDate ?? null,
            end_date: query.endDate ?? null,
          },
          page: query.page,
          page_size: query.pageSize,
          row_count: result.rows.length,
          total: result.total,
          status_code: 200,
          duration_ms: Date.now() - startedAt,
          request_id: request.id,
        });

        await reply.status(200).send({
          entries: result.rows.map((row) => mapAuditRow(row)),
          pagination: {
            page: query.page,
            pageSize: query.pageSize,
            total: result.total,
          },
        });
      } finally {
        client.release();
      }
    },
  );
}
