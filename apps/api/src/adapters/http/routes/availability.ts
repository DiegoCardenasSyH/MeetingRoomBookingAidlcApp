import type { FastifyInstance } from 'fastify';
import type { AuthServiceV1 } from '../../../domain/contracts/AuthServiceV1.js';
import type { AvailabilityService } from '../../../domain/services/AvailabilityService.js';
import { createBookingAuthMiddleware } from '../middleware/bookingAuth.js';
import { sendProblem } from '../problemDetails.js';
import { availabilityQuerySchema } from '../schemas/bookingSchemas.js';
import {
  BookingOutsideHoursError,
  BookingValidationError,
} from '../../../domain/errors/BookingErrors.js';

/** Dependencies the availability route needs, injected from the composition root. */
export interface AvailabilityRouteDependencies {
  authService: AuthServiceV1;
  availabilityService: AvailabilityService;
}

/**
 * Availability route (Workflow 3; FR4.1–FR4.4, BR3.1, BR3.2): authenticated
 * query for the per-room availability of a UTC range, enriched with room
 * details. The range is boundary-validated at the schema; the wholly-outside
 * case answers 400 OUTSIDE_HOURS and a fan-out that exceeds the aggregate
 * budget answers a 503-class ProblemDetails.
 */
export function registerAvailabilityRoutes(
  app: FastifyInstance,
  deps: AvailabilityRouteDependencies,
): void {
  const authenticate = createBookingAuthMiddleware(deps.authService);

  app.get('/rooms/availability', { preHandler: [authenticate] }, async (request, reply) => {
    const query = availabilityQuerySchema.parse(request.query ?? {});
    try {
      const results = await deps.availabilityService.getAvailability({
        startTime: new Date(query.start),
        endTime: new Date(query.end),
      });
      return reply.status(200).send(results);
    } catch (error) {
      if (error instanceof BookingOutsideHoursError) {
        return sendProblem(reply, request, 400, 'Outside Hours', error.message);
      }
      if (error instanceof BookingValidationError) {
        return sendProblem(reply, request, 400, 'Bad Request', error.message);
      }
      throw error;
    }
  });
}
