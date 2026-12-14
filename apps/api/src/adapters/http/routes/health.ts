import type { FastifyInstance } from 'fastify';
import type pg from 'pg';

/** Timeout for the readiness DB probe (RD1.4: 1 second). */
const READY_PROBE_TIMEOUT_MS = 1000;

/**
 * Health probes (RD1.4 / Q6, OBS-u4.2 / REL-u4.2):
 * - GET /health — combined shallow+deep probe: the process liveness is always
 *   reported and the deep `SELECT 1` database check runs with a 1-second
 *   timeout (503 when the database is unreachable). Unauthenticated; exposes
 *   no data beyond the status words.
 * - GET /health/live — process is up; no dependencies checked.
 * - GET /health/ready — the service can serve traffic: runs `SELECT 1` with a
 *   1-second timeout; 503 when the database is unreachable.
 */
export function registerHealthRoutes(app: FastifyInstance, pool: pg.Pool): void {
  app.get('/health', async (request, reply) => {
    try {
      await withTimeout(pool.query('SELECT 1;'), READY_PROBE_TIMEOUT_MS);
      return { status: 'ok', checks: { process: 'ok', database: 'ok' } };
    } catch (error) {
      request.log.warn({ err: error }, 'Health probe failed: database unreachable');
      return reply.status(503).send({ status: 'degraded', checks: { process: 'ok', database: 'unavailable' } });
    }
  });

  app.get('/health/live', async () => ({ status: 'ok' }));

  app.get('/health/ready', async (request, reply) => {
    try {
      await withTimeout(pool.query('SELECT 1;'), READY_PROBE_TIMEOUT_MS);
      return { status: 'ok' };
    } catch (error) {
      request.log.warn({ err: error }, 'Readiness probe failed: database unreachable');
      return reply.status(503).type('application/problem+json').send({
        type: 'https://meeting-room-booking.example.com/errors/service-unavailable',
        title: 'Service Unavailable',
        status: 503,
        detail: 'Database is not reachable',
        instance: request.url,
      });
    }
  });
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Probe timed out after ${timeoutMs}ms`)),
      timeoutMs,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
