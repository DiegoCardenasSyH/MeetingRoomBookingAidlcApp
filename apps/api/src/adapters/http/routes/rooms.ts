import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { RoomService, UpdateRoomInput } from '../../../domain/services/RoomService.js';
import type { RoomRepository } from '../../../domain/repositories/RoomRepository.js';
import type { AuthServiceV1 } from '../../../domain/contracts/AuthServiceV1.js';
import type { RoomMetrics } from '../../observability/metricsHooks.js';
import { createAuthMiddleware } from '../middleware/authMiddleware.js';
import {
  parseRoomPagination,
  roomCreateRequestSchema,
  roomUpdateRequestSchema,
} from '../schemas/rooms.js';
import {
  RoomDeactivationBlockedError,
  RoomNameConflictError,
  RoomNotFoundError,
} from '../../../domain/errors/RoomErrors.js';

/** Dependencies the room routes need, injected from the composition root. */
export interface RoomRouteDependencies {
  /** Contract 5: token validation as a plain synchronous in-process call (Q2). */
  authService: AuthServiceV1;
  roomService: RoomService;
  roomRepository: RoomRepository;
  roomMetrics: RoomMetrics;
}

/**
 * Role check on the write endpoints (BR2.2, NFR2.9.1): server-side, a pure
 * function of the already-validated identity — it never re-reads the token or
 * calls auth again (one validation per request).
 */
async function requireAdmin(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (request.user?.role !== 'admin') {
    await reply.status(403).type('application/problem+json').send({
      type: 'https://meeting-room-booking.example.com/errors/forbidden',
      title: 'Forbidden',
      status: 403,
      detail: 'Admin access required',
      instance: request.url || '/',
    });
  }
}

/** Increments the NFR-OBS-3 counter for a handler-decided conflict, then rethrows for the error mapper. */
async function recordConflict(
  roomMetrics: RoomMetrics,
  cause: 'blocking_bookings' | 'name_collision',
  error: unknown,
): Promise<never> {
  roomMetrics.deactivationConflicts.inc({ cause });
  throw error;
}

/**
 * Room routes (WF2.1–WF2.5, FR7.1): the five endpoints of the room catalog.
 *
 * - Every endpoint requires a valid bearer token (BR2.1); the auth middleware
 *   validates it through `AuthServiceV1.validateToken` as a plain synchronous
 *   in-process call (Q2 security-design decision) and maps failure to 401.
 * - Writes require the admin role (BR2.2) → 403 "Admin access required".
 * - Domain errors are mapped to RFC 7807 ProblemDetails by the shared error
 *   handler; no stack traces reach clients (NFR2.12).
 * - Requests that name a room log `room_id` (NFR-OBS-5).
 */
export function registerRoomRoutes(app: FastifyInstance, deps: RoomRouteDependencies): void {
  const authenticate = createAuthMiddleware(deps.authService);

  // WF2.1 — GET /rooms: paginated active-room catalog (BR2.1, BR2.5).
  app.get('/rooms', { preHandler: [authenticate] }, async (request) => {
    const { page, pageSize } = parseRoomPagination(
      (request.query ?? {}) as Record<string, unknown>,
    );
    const result = await deps.roomRepository.listActive(page, pageSize);
    return {
      rooms: result.rooms,
      page,
      pageSize,
      total: result.total,
    };
  });

  // WF2.2 — GET /rooms/{roomId}: active room detail; deactivated → 404 (BR2.5, BR2.8).
  app.get('/rooms/:roomId', { preHandler: [authenticate] }, async (request) => {
    const { roomId } = request.params as { roomId: string };
    request.log.info({ room_id: roomId }, 'Room detail requested');
    const room = await deps.roomRepository.findActiveById(roomId);
    if (!room) {
      throw new RoomNotFoundError();
    }
    return room;
  });

  // WF2.3 — POST /rooms: admin create (BR2.2, BR2.3, BR2.7).
  app.post(
    '/rooms',
    { preHandler: [authenticate, requireAdmin] },
    async (request, reply) => {
      const body = roomCreateRequestSchema.parse(request.body);
      try {
        const room = await deps.roomService.create(body);
        return reply.status(201).send(room);
      } catch (error) {
        if (error instanceof RoomNameConflictError) {
          return recordConflict(deps.roomMetrics, 'name_collision', error);
        }
        throw error;
      }
    },
  );

  // WF2.4 — PUT /rooms/{roomId}: admin update incl. re-activation (BR2.2, BR2.6, BR2.7, BR2.8).
  app.put(
    '/rooms/:roomId',
    { preHandler: [authenticate, requireAdmin] },
    async (request) => {
      const { roomId } = request.params as { roomId: string };
      request.log.info({ room_id: roomId }, 'Room update requested');
      const body = roomUpdateRequestSchema.parse(request.body);
      try {
        // Zod's `.partial()` types optional fields as `T | undefined`; the
      // domain input distinguishes absent from undefined, and undefined
      // members are never sent by the parsed body.
      return await deps.roomService.update(roomId, body as UpdateRoomInput);
      } catch (error) {
        if (error instanceof RoomNameConflictError) {
          return recordConflict(deps.roomMetrics, 'name_collision', error);
        }
        throw error;
      }
    },
  );

  // WF2.5 — DELETE /rooms/{roomId}: admin soft-delete (BR2.2, BR2.4, BR2.8).
  app.delete(
    '/rooms/:roomId',
    { preHandler: [authenticate, requireAdmin] },
    async (request, reply) => {
      const { roomId } = request.params as { roomId: string };
      request.log.info({ room_id: roomId }, 'Room deactivation requested');
      try {
        await deps.roomService.deactivate(roomId);
      } catch (error) {
        if (error instanceof RoomDeactivationBlockedError) {
          return recordConflict(deps.roomMetrics, 'blocking_bookings', error);
        }
        throw error;
      }
      return reply.status(200).send({ roomId, status: 'deactivated' });
    },
  );
}
