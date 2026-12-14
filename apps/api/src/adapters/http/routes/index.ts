import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import type { AuthService } from '../../../domain/services/AuthService.js';
import type { RoomService } from '../../../domain/services/RoomService.js';
import type { RoomRepository } from '../../../domain/repositories/RoomRepository.js';
import type { BookingService } from '../../../domain/services/BookingService.js';
import type { AvailabilityService } from '../../../domain/services/AvailabilityService.js';
import type { ConfigService } from '../../../domain/services/ConfigService.js';
import type { AuthMetrics } from '../../observability/metrics.js';
import type { RoomMetrics } from '../../observability/metricsHooks.js';
import type { BookingMetrics } from '../../observability/bookingMetrics.js';
import { registerAuthRoutes } from './auth.js';
import { registerHealthRoutes } from './health.js';
import { registerRoomRoutes } from './rooms.js';
import { registerBookingRoutes } from './bookings.js';
import { registerAvailabilityRoutes } from './availability.js';
import { registerConfigRoutes } from './config.js';

/** Dependencies the route layer needs, injected from the composition root. */
export interface RouteDependencies {
  authService: AuthService;
  pool: Pool;
  metrics: AuthMetrics;
  roomService: RoomService;
  roomRepository: RoomRepository;
  roomMetrics: RoomMetrics;
  /** BookingUnit wiring (u4-booking); present in the production composition root. */
  bookingService?: BookingService;
  availabilityService?: AvailabilityService;
  configService?: ConfigService;
  bookingMetrics?: BookingMetrics;
}

/**
 * Registers every unit's HTTP routes (OD1.1: /metrics is served for the
 * Prometheus pull model; bound to an internal interface in deployment):
 * auth (UC1–UC3), health probes (RD1.4), the room catalog (WF2.1–WF2.5) and
 * the booking/availability/config surface of u4-booking (WF1–WF5).
 */
export function registerRoutes(app: FastifyInstance, deps: RouteDependencies): void {
  registerAuthRoutes(app, deps.authService);
  registerHealthRoutes(app, deps.pool);
  registerRoomRoutes(app, {
    authService: deps.authService,
    roomService: deps.roomService,
    roomRepository: deps.roomRepository,
    roomMetrics: deps.roomMetrics,
  });
  if (deps.bookingService && deps.configService && deps.bookingMetrics) {
    registerBookingRoutes(app, {
      authService: deps.authService,
      bookingService: deps.bookingService,
      configService: deps.configService,
      bookingMetrics: deps.bookingMetrics,
    });
  }
  if (deps.availabilityService && deps.configService) {
    registerAvailabilityRoutes(app, {
      authService: deps.authService,
      availabilityService: deps.availabilityService,
    });
  }
  if (deps.configService) {
    registerConfigRoutes(app, {
      authService: deps.authService,
      configService: deps.configService,
    });
  }

  app.get('/metrics', async (_request, reply) => {
    const body = await deps.metrics.render();
    return reply.status(200).type(deps.metrics.contentType).send(body);
  });
}
