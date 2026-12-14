import type { FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import type { AuthServiceV1 } from '../../../domain/contracts/AuthServiceV1.js';

/** Identity attached to a request after successful token validation. */
export interface RequestUser {
  userId: string;
  role: 'employee' | 'admin';
}

declare module 'fastify' {
  interface FastifyRequest {
    user?: RequestUser;
  }
}

const BEARER_PREFIX = 'Bearer ';

/**
 * Builds the authentication preHandler (UC4): extracts the Bearer token and
 * validates it through `AuthServiceV1.validateToken`. On failure it replies
 * 401 with a generic RFC 7807 body (NFR2.5) and never exposes which check
 * failed.
 */
export function createAuthMiddleware(authService: AuthServiceV1): preHandlerHookHandler {
  return async function authenticate(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    const header = request.headers.authorization;
    const token = header?.startsWith(BEARER_PREFIX)
      ? header.slice(BEARER_PREFIX.length)
      : undefined;

    if (!token) {
      await replyUnauthenticated(reply);
      return;
    }

    const result = await authService.validateToken(token);
    if (!result.success) {
      await replyUnauthenticated(reply);
      return;
    }

    request.user = { userId: result.userId, role: result.role };
  };
}

async function replyUnauthenticated(reply: FastifyReply): Promise<void> {
  await reply.status(401).type('application/problem+json').send({
    type: 'https://meeting-room-booking.example.com/errors/unauthorized',
    title: 'Unauthorized',
    status: 401,
    detail: 'Authentication failed',
    instance: '/',
  });
}
