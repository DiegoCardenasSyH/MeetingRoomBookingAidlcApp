import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import type { AuthService } from '../../../domain/services/AuthService.js';
import type { RoomService } from '../../../domain/services/RoomService.js';
import type { RoomRepository } from '../../../domain/repositories/RoomRepository.js';
import type { AuthMetrics } from '../../observability/metrics.js';
import type { RoomMetrics } from '../../observability/metricsHooks.js';
import { registerAuthRoutes } from './auth.js';
import { registerHealthRoutes } from './health.js';
import { registerRoomRoutes } from './rooms.js';

/** Dependencies the route layer needs, injected from the composition root. */
export interface RouteDependencies {
  authService: AuthService;
  pool: Pool;
  metrics: AuthMetrics;
  roomService: RoomService;
  roomRepository: RoomRepository;
  roomMetrics: RoomMetrics;
}

/**
 * Registers every unit's HTTP routes (OD1.1: /metrics is served for the
 * Prometheus pull model; bound to an internal interface in deployment):
 * auth (UC1–UC3), health probes (RD1.4) and the room catalog (WF2.1–WF2.5).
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

  app.get('/metrics', async (_request, reply) => {
    const body = await deps.metrics.render();
    return reply.status(200).type(deps.metrics.contentType).send(body);
  });
}
