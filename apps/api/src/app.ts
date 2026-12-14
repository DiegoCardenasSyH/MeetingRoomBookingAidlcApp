import Fastify, { type FastifyInstance, type FastifyBaseLogger } from 'fastify';
import type { Config } from './config/index.js';
import type { Logger } from './adapters/observability/logger.js';
import type { AuthMetrics } from './adapters/observability/metrics.js';
import type { RoomMetrics } from './adapters/observability/metricsHooks.js';
import { registerRoomRouteMetrics } from './adapters/observability/metricsHooks.js';
import type pg from 'pg';
import type { AuthService } from './domain/services/AuthService.js';
import type { RoomService } from './domain/services/RoomService.js';
import type { RoomRepository } from './domain/repositories/RoomRepository.js';
import { registerErrorHandler } from './adapters/http/errorHandler.js';
import { registerRoutes } from './adapters/http/routes/index.js';
import { registerAuditRoutes } from './audit/audit.routes.js';

/** Collapsible dependency bundle handed to the application factory. */
export interface AppDependencies {
  config: Config;
  logger: Logger;
  pool: pg.Pool;
  metrics: AuthMetrics;
  authService: AuthService;
  roomService: RoomService;
  roomRepository: RoomRepository;
  roomMetrics: RoomMetrics;
}

/**
 * Builds the Fastify application instance (TS1.2/ADR4): error handler
 * (NFR2.5 RFC 7807 mapping), auth routes (UC1–UC3), room routes (WF2.1–WF2.5),
 * health probes (RD1.4) and the /metrics endpoint (OD1.1).
 */
export async function buildApp(deps: AppDependencies): Promise<FastifyInstance> {
  const app = Fastify({
    // Fastify v4's vendored FastifyBaseLogger type requires `msgPrefix`,
    // which pino's own Logger type does not declare; the instance is
    // compatible at runtime.
    logger: deps.logger as unknown as FastifyBaseLogger,
    trustProxy: true,
  });

  registerErrorHandler(app);
  registerRoomRouteMetrics(app, deps.roomMetrics);
  registerRoutes(app, {
    authService: deps.authService,
    pool: deps.pool,
    metrics: deps.metrics,
    roomService: deps.roomService,
    roomRepository: deps.roomRepository,
    roomMetrics: deps.roomMetrics,
  });

  // AuditUnit surface (U5): the admin-only GET /audit endpoint (route
  // registration only — this is the plan's single shared-file touchpoint).
  registerAuditRoutes(app, {
    authService: deps.authService,
    pool: deps.pool,
    logger: deps.logger,
    auditTableName: deps.config.AUDIT_LOG_TABLE,
  });

  return app;
}
