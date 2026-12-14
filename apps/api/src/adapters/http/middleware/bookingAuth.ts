import type { FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import type { AuthServiceV1 } from '../../../domain/contracts/AuthServiceV1.js';
import { UpstreamTimeoutError } from '../../../domain/errors/BookingErrors.js';
import { sendServiceUnavailable, sendUnauthorized } from '../problemDetails.js';

/** Security design Q1: the validateToken context deadline. */
export const AUTH_TIMEOUT_MS = 5_000;

/**
 * Authentication preHandler for the booking/availability/config routes
 * (BR1.1, REL-u4.5): `AuthServiceV1.validateToken` raced against the 5 s
 * budget. An invalid token answers 401; a timeout or error answers a
 * 503-class ProblemDetails — the request is never served unauthenticated and
 * never retried (Contract 1: fail fast, no retry).
 */
export function createBookingAuthMiddleware(
  authService: AuthServiceV1,
  timeoutMs: number = AUTH_TIMEOUT_MS,
): preHandlerHookHandler {
  return async function authenticate(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    const header = request.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : undefined;

    if (!token) {
      sendUnauthorized(reply, request);
      return;
    }

    try {
      const result = await withDeadline(authService.validateToken(token), timeoutMs);
      if (!result.success) {
        sendUnauthorized(reply, request);
        return;
      }
      request.user = { userId: result.userId, role: result.role };
    } catch {
      sendServiceUnavailable(reply, request);
    }
  };
}

function withDeadline<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new UpstreamTimeoutError()), timeoutMs);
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
