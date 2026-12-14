import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import type { AuthService } from '../../../domain/services/AuthService.js';
import type { AuthMetrics } from '../../observability/metrics.js';
import { registerAuthRoutes } from './auth.js';
import { registerHealthRoutes } from './health.js';

/** Dependencies the route layer needs, injected from the composition root. */
export interface RouteDependencies {
  authService: AuthService;
  pool: Pool;
  metrics: AuthMetrics;
}

/**
 * Registers every AuthUnit HTTP route (OD1.1: /metrics is served for the
 * Prometheus pull model; bound to an internal interface in deployment).
 */
export function registerRoutes(app: FastifyInstance, deps: RouteDependencies): void {
  registerAuthRoutes(app, deps.authService);
  registerHealthRoutes(app, deps.pool);

  app.get('/metrics', async (_request, reply) => {
    const body = await deps.metrics.render();
    return reply.status(200).type(deps.metrics.contentType).send(body);
  });
}
