import client, { type Registry } from 'prom-client';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Logger } from 'pino';

/**
 * BookingUnit metrics (OBS-u4.3, Q6): counters registered on the shared
 * prom-client Registry so they ride the existing GET /metrics exposition.
 * No latency histograms — the observability baseline chose counters + logs.
 */
export class BookingMetrics {
  readonly registry: Registry;

  /** Booking creations by outcome: success | conflict | rejected | error. */
  readonly created: client.Counter<'outcome'>;
  /** Cancellations by outcome and canceller role: owner | admin. */
  readonly cancelled: client.Counter<'outcome' | 'canceller_role'>;
  /** Failed booking-route requests by error class (OBS-u4.3). */
  readonly failedRequests: client.Counter<'error_class'>;
  /** Process uptime gauge (OBS-u4.3). */
  readonly uptime: client.Gauge;

  constructor(registry: Registry = new client.Registry()) {
    this.registry = registry;
    this.created = new client.Counter({
      name: 'bookings_created_total',
      help: 'Booking creation attempts by outcome (success | conflict | rejected | error)',
      labelNames: ['outcome'],
      registers: [registry],
    });
    this.cancelled = new client.Counter({
      name: 'bookings_cancelled_total',
      help: 'Booking cancellations by outcome and canceller role (owner | admin)',
      labelNames: ['outcome', 'canceller_role'],
      registers: [registry],
    });
    this.failedRequests = new client.Counter({
      name: 'booking_requests_failed_total',
      help:
        'Failed booking-route requests by error class (unauthorized | forbidden | invalid | conflict | not_found | upstream_timeout | server_error)',
      labelNames: ['error_class'],
      registers: [registry],
    });
    this.uptime = new client.Gauge({
      name: 'process_uptime_seconds',
      help: 'Process uptime in seconds',
      registers: [registry],
      collect() {
        this.set(process.uptime());
      },
    });
  }
}

/** HTTP status → error_class mapping for the failed-request counter (OBS-u4.3). */
function errorClassOf(status: number): string | null {
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 400) return 'invalid';
  if (status === 409) return 'conflict';
  if (status === 404) return 'not_found';
  if (status === 503) return 'upstream_timeout';
  if (status >= 500) return 'server_error';
  return null;
}

/** Route prefixes whose requests are booking observability (OBS-u4.1). */
const BOOKING_ROUTE_PREFIXES = ['/bookings', '/rooms/availability', '/config'];

/**
 * Registers the booking request-outcome pipeline (OBS-u4.1, OBS-u4.3):
 * one structured `booking_request` log line per finished booking-route
 * request carrying `method`, `path`, `status`, `userId`, `role`,
 * `durationMs` and the request id, plus the failed-request counter
 * incremented at the point of outcome. Cancellation reasons are never logged
 * — only their presence (BR2.4 discipline).
 */
export function registerBookingObservability(
  app: FastifyInstance,
  logger: Logger,
  metrics: BookingMetrics,
): void {
  app.addHook('onResponse', async (request: FastifyRequest, reply: FastifyReply) => {
    const route = request.routeOptions?.url ?? '';
    const matches = BOOKING_ROUTE_PREFIXES.some(
      (prefix) => route.startsWith(prefix) || request.url.startsWith(prefix),
    );
    if (!matches) {
      return;
    }
    logger.info({
      signal: 'booking_request',
      method: request.method,
      path: request.url,
      status: reply.statusCode,
      userId: request.user?.userId ?? null,
      role: request.user?.role ?? null,
      durationMs: Math.round(reply.elapsedTime),
      requestId: request.id,
    });
    const errorClass = errorClassOf(reply.statusCode);
    if (errorClass !== null) {
      metrics.failedRequests.inc({ error_class: errorClass });
    }
  });
}
