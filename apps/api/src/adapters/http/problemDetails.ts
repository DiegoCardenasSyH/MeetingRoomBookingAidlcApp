import type { FastifyReply, FastifyRequest } from 'fastify';

/**
 * RFC 7807 ProblemDetails reply helpers for the booking/availability/config
 * routes (Contract 7, NFR2.5). The shared error handler stays authoritative
 * for Zod and the pre-existing units' errors; these helpers let the booking
 * routes answer their own domain errors without extending shared files.
 */
export function sendProblem(
  reply: FastifyReply,
  request: FastifyRequest,
  status: number,
  title: string,
  detail: string,
  extra?: Record<string, unknown>,
): void {
  const type = `https://meeting-room-booking.example.com/errors/${title
    .toLowerCase()
    .replace(/\s+/g, '-')}`;
  void reply
    .status(status)
    .type('application/problem+json')
    .send({
      type,
      title,
      status,
      detail,
      instance: request.url || '/',
      ...(extra ?? {}),
    });
}

/** The generic 401 body — identical wording on every 401 path (NFR2.5). */
export function sendUnauthorized(reply: FastifyReply, request: FastifyRequest): void {
  sendProblem(reply, request, 401, 'Unauthorized', 'Authentication failed');
}

/** The generic 403 body — admin/owner checks reply with it (BR2.2, BR4.2, BR5.1). */
export function sendForbidden(reply: FastifyReply, request: FastifyRequest): void {
  sendProblem(reply, request, 403, 'Forbidden', 'Insufficient permissions');
}

/** The generic 503 body for upstream timeouts and degraded collaborators (REL-u4.3, REL-u4.5). */
export function sendServiceUnavailable(reply: FastifyReply, request: FastifyRequest): void {
  sendProblem(reply, request, 503, 'Service Unavailable', 'Upstream service did not respond in time');
}
