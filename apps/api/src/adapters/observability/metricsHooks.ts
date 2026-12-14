import client, { type Registry } from 'prom-client';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AuthMetricsHooks } from '../../domain/services/AuthService.js';
import type { AuthMetrics } from './metrics.js';

/**
 * Adapts the prom-client counters to the domain's {@link AuthMetricsHooks}
 * interface, so the domain layer reports observability events without
 * depending on prom-client (OB2.1).
 */
export function createMetricsHooks(metrics: AuthMetrics): AuthMetricsHooks {
  return {
    loginAttempt(result) {
      metrics.loginAttempts.inc({ result });
    },
    lockout() {
      metrics.lockouts.inc();
    },
    tokenValidation(result) {
      metrics.tokenValidations.inc({ result });
    },
    refreshRotation() {
      metrics.refreshRotations.inc();
    },
    refreshRejection() {
      metrics.refreshRejections.inc();
    },
  };
}

/**
 * RoomUnit metrics (NFR-OBS-1–5, Q3 observability-design decision).
 *
 * The deactivation-conflict counter is incremented in the room handlers, not
 * the middleware, because the two conflict kinds are handler decisions
 * (NFR-OBS-3); it is informational, not alerting. The HTTP request-rate
 * counter and latency histogram carry the room route label so room endpoints
 * ride the shared per-request instrumentation pipeline with their own label.
 */
export class RoomMetrics {
  readonly registry: Registry;

  /** Deactivation conflicts by cause: blocking_bookings (BR2.4) | name_collision (BR2.3). */
  readonly deactivationConflicts: client.Counter<'cause'>;
  /** Room-endpoint requests by route label and status class (NFR-OBS-1, NFR-OBS-4). */
  readonly roomRequests: client.Counter<'route' | 'status'>;
  /** Room-endpoint latency histogram by route label (NFR-OBS-1). */
  readonly roomRequestDuration: client.Histogram<'route'>;

  constructor(registry: Registry = new client.Registry()) {
    this.registry = registry;
    this.deactivationConflicts = new client.Counter({
      name: 'room_deactivation_conflicts_total',
      help: 'Room deactivation conflicts by cause (blocking_bookings | name_collision)',
      labelNames: ['cause'],
      registers: [registry],
    });
    this.roomRequests = new client.Counter({
      name: 'room_http_requests_total',
      help: 'Room-endpoint HTTP requests by route and status class',
      labelNames: ['route', 'status'],
      registers: [registry],
    });
    this.roomRequestDuration = new client.Histogram({
      name: 'room_http_request_duration_seconds',
      help: 'Room-endpoint request latency in seconds by route',
      labelNames: ['route'],
      buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.2, 0.5, 1],
      registers: [registry],
    });
  }
}

/** The five room routes, as registered with Fastify (route-label source, Q3). */
const ROOM_ROUTE_LABELS: readonly string[] = [
  '/rooms',
  '/rooms/:roomId',
];

/** HTTP methods that carry the room route label (GET /rooms, GET /rooms/{id}, POST/PUT/DELETE /rooms/{id}). */
const ROOM_ROUTE_METHODS: ReadonlySet<string> = new Set(['GET', 'POST', 'PUT', 'DELETE']);

/** True when the finished request was served by one of the room routes. */
function roomRouteLabel(request: FastifyRequest): string | null {
  const url = request.routeOptions?.url;
  if (!url || !ROOM_ROUTE_LABELS.includes(url)) {
    return null;
  }
  return ROOM_ROUTE_METHODS.has(request.method) ? url : null;
}

/**
 * Registers the five room routes in the shared per-request metrics
 * middleware with a room route label (NFR-OBS-1, NFR-OBS-2, NFR-OBS-4, Q3):
 * request rate, latency histogram and HTTP status-class counters tagged by
 * the matched room route. Uses the same onResponse hook moment the shared
 * instrumentation pipeline rides — no second pipeline.
 */
export function registerRoomRouteMetrics(app: FastifyInstance, roomMetrics: RoomMetrics): void {
  app.addHook('onResponse', async (request: FastifyRequest, reply: FastifyReply) => {
    const route = roomRouteLabel(request);
    if (!route) {
      return;
    }
    const statusClass = `${Math.floor(reply.statusCode / 100)}xx`;
    roomMetrics.roomRequests.inc({ route, status: statusClass });
    const seconds = reply.elapsedTime.toFixed(9);
    roomMetrics.roomRequestDuration.observe({ route }, Number(seconds));
  });
}
