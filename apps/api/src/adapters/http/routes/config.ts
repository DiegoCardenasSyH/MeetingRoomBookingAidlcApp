import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AuthServiceV1 } from '../../../domain/contracts/AuthServiceV1.js';
import type { ConfigService } from '../../../domain/services/ConfigService.js';
import { createBookingAuthMiddleware } from '../middleware/bookingAuth.js';
import { sendForbidden, sendProblem } from '../problemDetails.js';
import {
  businessHoursRequestSchema,
  holidayCreateSchema,
  holidayDateQuerySchema,
  holidayUpdateSchema,
  rateLimitRequestSchema,
} from '../schemas/configSchemas.js';
import { ConfigValidationError } from '../../../domain/errors/BookingErrors.js';

/** Dependencies the config routes need, injected from the composition root. */
export interface ConfigRouteDependencies {
  authService: AuthServiceV1;
  configService: ConfigService;
}

/**
 * Admin check on the write endpoints (BR4.2, BR4.3, BR4.4): a pure function
 * of the already-validated identity — one token validation per request.
 */
async function requireAdmin(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (request.user?.role !== 'admin') {
    sendForbidden(reply, request);
  }
}

/**
 * Configuration routes (Workflow 5; FR6.1, BR4.2–BR4.4): admin writes for
 * the business-hours singleton, the holiday calendar and the rate-limit
 * settings; authenticated reads for everyone. Every admin write invalidates
 * the ConfigService cache (Q4). Invalid values answer 400 with the shared
 * ProblemDetails shape.
 */
export function registerConfigRoutes(app: FastifyInstance, deps: ConfigRouteDependencies): void {
  const authenticate = createBookingAuthMiddleware(deps.authService);
  const adminPreHandlers = [authenticate, requireAdmin];

  const handleConfigError = (
    error: unknown,
    request: FastifyRequest,
    reply: FastifyReply,
  ): boolean => {
    if (error instanceof ConfigValidationError) {
      sendProblem(reply, request, 400, 'Bad Request', error.message);
      return true;
    }
    return false;
  };

  // GET /config/business-hours — authenticated read (Contract 7).
  app.get('/config/business-hours', { preHandler: [authenticate] }, async () => {
    return deps.configService.getBusinessHours();
  });

  // PUT /config/business-hours — admin write (BR4.2).
  app.put('/config/business-hours', { preHandler: adminPreHandlers }, async (request, reply) => {
    const body = businessHoursRequestSchema.parse(request.body);
    try {
      const config = await deps.configService.updateBusinessHours(body);
      return reply.status(200).send(config);
    } catch (error) {
      if (handleConfigError(error, request, reply)) {
        return reply;
      }
      throw error;
    }
  });

  // GET /config/business-hours/holidays — authenticated read (BR4.3).
  app.get(
    '/config/business-hours/holidays',
    { preHandler: [authenticate] },
    async () => {
      return { holidays: await deps.configService.getHolidays() };
    },
  );

  // POST /config/business-hours/holidays — admin create (BR4.3).
  app.post(
    '/config/business-hours/holidays',
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const body = holidayCreateSchema.parse(request.body);
      try {
        const holiday = await deps.configService.addHoliday(body);
        return reply.status(201).send(holiday);
      } catch (error) {
        if (handleConfigError(error, request, reply)) {
          return reply;
        }
        throw error;
      }
    },
  );

  // PUT /config/business-hours/holidays?date=… — admin rename (BR4.3).
  app.put(
    '/config/business-hours/holidays',
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const query = holidayDateQuerySchema.parse(request.query ?? {});
      const body = holidayUpdateSchema.parse(request.body);
      try {
        const holiday = await deps.configService.updateHoliday(query.date, body.name);
        if (!holiday) {
          return sendProblem(reply, request, 404, 'Not Found', 'Holiday not found');
        }
        return reply.status(200).send(holiday);
      } catch (error) {
        if (handleConfigError(error, request, reply)) {
          return reply;
        }
        throw error;
      }
    },
  );

  // DELETE /config/business-hours/holidays?date=… — admin delete (BR4.3).
  app.delete(
    '/config/business-hours/holidays',
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const query = holidayDateQuerySchema.parse(request.query ?? {});
      const deleted = await deps.configService.deleteHoliday(query.date);
      if (!deleted) {
        return sendProblem(reply, request, 404, 'Not Found', 'Holiday not found');
      }
      return reply.status(204).send();
    },
  );

  // GET /config/rate-limit — authenticated read (BR4.4).
  app.get('/config/rate-limit', { preHandler: [authenticate] }, async () => {
    return deps.configService.getRateLimit();
  });

  // PUT /config/rate-limit — admin write (BR4.4).
  app.put('/config/rate-limit', { preHandler: adminPreHandlers }, async (request, reply) => {
    const body = rateLimitRequestSchema.parse(request.body);
    try {
      const config = await deps.configService.updateRateLimit(body);
      return reply.status(200).send(config);
    } catch (error) {
      if (handleConfigError(error, request, reply)) {
        return reply;
      }
      throw error;
    }
  });
}
