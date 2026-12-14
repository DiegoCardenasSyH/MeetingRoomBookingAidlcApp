import type { FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import type { ConfigService } from '../../../domain/services/ConfigService.js';
import { sendProblem } from '../problemDetails.js';

/**
 * Per-user rate limiting for the booking routes (Q2, Contract 7, and the
 * recorded BR4.4 deviation: in this deployment enforcement happens at the
 * app edge instead of the gateway).
 *
 * - Sliding in-process window keyed by the **validated** `userId` (the
 *   middleware is chained after the auth middleware — an unauthenticated
 *   request never reaches it).
 * - Limits and window length are read from the ConfigService (the 60 s-TTL
 *   cached values, so admin updates take effect promptly).
 * - Every answered request carries `X-RateLimit-Limit/Remaining/Reset`; a
 *   rejected request answers 429 with an RFC 7807 ProblemDetails body.
 */
export function createBookingRateLimitMiddleware(
  configService: ConfigService,
): preHandlerHookHandler {
  const windows = new Map<string, number[]>();

  return async function rateLimit(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    const config = await configService.getRateLimit();
    const limit = config.requestsPerMinute;
    const windowMs = config.windowSeconds * 1_000;
    const now = Date.now();
    const userId = request.user?.userId ?? 'anonymous';

    const timestamps = (windows.get(userId) ?? []).filter((stamp) => stamp > now - windowMs);
    const remaining = Math.max(limit - timestamps.length - 1, 0);
    const resetSeconds =
      timestamps.length > 0
        ? Math.ceil((timestamps[0]! + windowMs) / 1_000)
        : Math.ceil((now + windowMs) / 1_000);

    reply.header('X-RateLimit-Limit', limit);
    reply.header('X-RateLimit-Reset', resetSeconds);

    if (timestamps.length >= limit) {
      reply.header('X-RateLimit-Remaining', 0);
      sendProblem(reply, request, 429, 'Too Many Requests', 'Rate limit exceeded. Try again later.');
      return;
    }

    timestamps.push(now);
    windows.set(userId, timestamps);
    reply.header('X-RateLimit-Remaining', remaining);
  };
}
