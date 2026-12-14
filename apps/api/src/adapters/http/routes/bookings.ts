import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { BookingService } from '../../../domain/services/BookingService.js';
import type { ConfigService } from '../../../domain/services/ConfigService.js';
import type { AuthServiceV1 } from '../../../domain/contracts/AuthServiceV1.js';
import type { BookingMetrics } from '../../observability/bookingMetrics.js';
import { createBookingAuthMiddleware } from '../middleware/bookingAuth.js';
import { createBookingRateLimitMiddleware } from '../middleware/bookingRateLimit.js';
import { sendProblem, sendServiceUnavailable } from '../problemDetails.js';
import {
  bookingCreateRequestSchema,
  bookingListQuerySchema,
  cancelBookingRequestSchema,
  idempotencyKeyHeaderSchema,
  parseBookingPagination,
} from '../schemas/bookingSchemas.js';
import {
  BookingAlreadyStartedError,
  BookingForbiddenError,
  BookingNotFoundError,
  BookingOutsideHoursError,
  BookingOverlapError,
  BookingValidationError,
  IdempotencyKeyConflictError,
  UpstreamTimeoutError,
} from '../../../domain/errors/BookingErrors.js';

/** Dependencies the booking routes need, injected from the composition root. */
export interface BookingRouteDependencies {
  authService: AuthServiceV1;
  bookingService: BookingService;
  configService: ConfigService;
  bookingMetrics: BookingMetrics;
}

/**
 * Maps a booking domain error to its RFC 7807 response and the matching
 * `bookings_created_total` outcome (OBS-u4.3). Returns true when the error
 * was handled; unknown errors are rethrown for the shared error handler.
 */
function handleBookingError(
  error: unknown,
  request: FastifyRequest,
  reply: FastifyReply,
  metrics: BookingMetrics,
  phase: 'create' | 'cancel' | 'read',
): boolean {
  if (error instanceof BookingOverlapError) {
    if (phase === 'create') {
      metrics.created.inc({ outcome: 'conflict' });
    }
    sendProblem(reply, request, 409, 'Booking Overlap', error.message, {
      ...(error.conflict
        ? {
            conflictingBooking: {
              bookingId: error.conflict.bookingId,
              roomId: error.conflict.roomId,
              startTime: error.conflict.startTime.toISOString(),
              endTime: error.conflict.endTime.toISOString(),
            },
          }
        : {}),
      suggestions: (error.suggestions ?? []).map((slot) => ({
        start: slot.start.toISOString(),
        end: slot.end.toISOString(),
      })),
    });
    return true;
  }
  if (error instanceof IdempotencyKeyConflictError) {
    if (phase === 'create') {
      metrics.created.inc({ outcome: 'conflict' });
    }
    sendProblem(reply, request, 409, 'Conflict', error.message);
    return true;
  }
  if (error instanceof BookingOutsideHoursError) {
    if (phase === 'create') {
      metrics.created.inc({ outcome: 'rejected' });
    }
    sendProblem(reply, request, 400, 'Outside Hours', error.message);
    return true;
  }
  if (error instanceof BookingValidationError) {
    if (phase === 'create') {
      metrics.created.inc({ outcome: 'rejected' });
    }
    sendProblem(reply, request, 400, 'Bad Request', error.message);
    return true;
  }
  if (error instanceof BookingNotFoundError) {
    if (phase === 'create') {
      metrics.created.inc({ outcome: 'rejected' });
    }
    sendProblem(reply, request, 404, 'Not Found', error.message);
    return true;
  }
  if (error instanceof BookingForbiddenError) {
    if (phase === 'create') {
      metrics.created.inc({ outcome: 'rejected' });
    }
    sendProblem(reply, request, 403, 'Forbidden', error.message);
    return true;
  }
  if (error instanceof BookingAlreadyStartedError) {
    if (phase === 'cancel') {
      metrics.cancelled.inc({ outcome: 'rejected', canceller_role: request.user?.role ?? 'owner' });
    }
    sendProblem(reply, request, 409, 'Cannot Cancel', error.message);
    return true;
  }
  if (error instanceof UpstreamTimeoutError) {
    if (phase === 'create') {
      metrics.created.inc({ outcome: 'error' });
    }
    sendServiceUnavailable(reply, request);
    return true;
  }
  if (error instanceof Error && phase === 'create') {
    metrics.created.inc({ outcome: 'error' });
  }
  return false;
}

/**
 * Booking routes (Workflow 1, 2, 4; FR7.1): create (idempotent), list,
 * detail and cancel. Every endpoint requires a valid bearer token (BR1.1)
 * raced against the 5 s budget, and the per-user rate limiter is chained
 * after the auth middleware (Q2, Contract 7 headers). Domain errors map to
 * the functional-spec RFC 7807 table; no stack traces reach clients (NFR2.5).
 */
export function registerBookingRoutes(app: FastifyInstance, deps: BookingRouteDependencies): void {
  const authenticate = createBookingAuthMiddleware(deps.authService);
  const rateLimit = createBookingRateLimitMiddleware(deps.configService);
  const bookingPreHandlers = [authenticate, rateLimit];

  // Workflow 1 — POST /bookings with the Idempotency-Key header.
  app.post('/bookings', { preHandler: bookingPreHandlers }, async (request, reply) => {
    const idempotencyKey = idempotencyKeyHeaderSchema.parse(request.headers['idempotency-key']);
    const body = bookingCreateRequestSchema.parse(request.body);
    try {
      const result = await deps.bookingService.createBooking({
        requester: request.user!,
        idempotencyKey,
        roomId: body.roomId,
        startTime: new Date(body.startTime),
        endTime: new Date(body.endTime),
      });
      deps.bookingMetrics.created.inc({ outcome: 'success' });
      return reply.status(result.outcome === 'created' ? 201 : 200).send(result.booking);
    } catch (error) {
      if (handleBookingError(error, request, reply, deps.bookingMetrics, 'create')) {
        return reply;
      }
      throw error;
    }
  });

  // Workflow 4 — GET /bookings: owner-scoped list, admin all/filtered (BR5.1).
  app.get('/bookings', { preHandler: bookingPreHandlers }, async (request, reply) => {
    const query = bookingListQuerySchema.parse(request.query ?? {});
    const { page, pageSize } = parseBookingPagination(query);
    try {
      const result = await deps.bookingService.listBookings({
        requester: request.user!,
        userId: query.userId ?? null,
        page,
        pageSize,
      });
      return reply.status(200).send({
        bookings: result.bookings,
        pagination: { page, pageSize, total: result.total },
      });
    } catch (error) {
      if (handleBookingError(error, request, reply, deps.bookingMetrics, 'read')) {
        return reply;
      }
      throw error;
    }
  });

  // Workflow 4 — GET /bookings/{id}: owner or admin (BR5.2).
  app.get('/bookings/:bookingId', { preHandler: bookingPreHandlers }, async (request, reply) => {
    const { bookingId } = request.params as { bookingId: string };
    try {
      const booking = await deps.bookingService.getBooking({
        requester: request.user!,
        bookingId,
      });
      return reply.status(200).send(booking);
    } catch (error) {
      if (handleBookingError(error, request, reply, deps.bookingMetrics, 'read')) {
        return reply;
      }
      throw error;
    }
  });

  // Workflow 2 — DELETE /bookings/{id}: owner before start / admin anytime.
  app.delete('/bookings/:bookingId', { preHandler: bookingPreHandlers }, async (request, reply) => {
    const { bookingId } = request.params as { bookingId: string };
    const body = cancelBookingRequestSchema.optional().parse(request.body);
    try {
      const result = await deps.bookingService.cancelBooking({
        requester: request.user!,
        bookingId,
        ...(body?.reason !== undefined ? { reason: body.reason } : {}),
      });
      deps.bookingMetrics.cancelled.inc({
        outcome: 'success',
        canceller_role: request.user?.role === 'admin' ? 'admin' : 'owner',
      });
      return reply.status(200).send(result.booking);
    } catch (error) {
      if (handleBookingError(error, request, reply, deps.bookingMetrics, 'cancel')) {
        return reply;
      }
      throw error;
    }
  });
}
