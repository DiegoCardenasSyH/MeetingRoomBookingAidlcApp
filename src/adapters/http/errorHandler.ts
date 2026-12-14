import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import {
  AccountLockedError,
  InvalidCredentialsError,
  InvalidRefreshTokenError,
  TokenValidationError,
} from '../../domain/errors/AuthErrors.js';

/**
 * RFC 7807 ProblemDetails payload (Contract 7 error format).
 */
export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance: string;
}

/** Generic authentication failure message shared by every 401 path (NFR2.5: no structure leakage). */
const GENERIC_AUTH_DETAIL = 'Authentication failed';

function problemDetails(
  request: FastifyRequest,
  status: number,
  title: string,
  detail: string,
): ProblemDetails {
  return {
    type: `https://meeting-room-booking.example.com/errors/${title
      .toLowerCase()
      .replace(/\s+/g, '-')}`,
    title,
    status,
    detail,
    instance: request.url || '/',
  };
}

/**
 * Maps domain errors and framework errors to RFC 7807 ProblemDetails
 * responses (NFR2.5). Authentication failures always return the same generic
 * body regardless of the underlying cause (unknown user, wrong password,
 * locked account, bad refresh token) so callers cannot enumerate accounts.
 * Unexpected errors return a generic 500 and are logged server-side.
 */
export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error: Error & { statusCode?: number }, request, reply) => {
    if (error instanceof ZodError) {
      const problem = problemDetails(request, 400, 'Bad Request', 'Request body is invalid');
      return reply.status(400).type('application/problem+json').send(problem);
    }

    if (
      error instanceof InvalidCredentialsError ||
      error instanceof AccountLockedError ||
      error instanceof InvalidRefreshTokenError ||
      error instanceof TokenValidationError
    ) {
      const problem = problemDetails(request, 401, 'Unauthorized', GENERIC_AUTH_DETAIL);
      return reply.status(401).type('application/problem+json').send(problem);
    }

    if (error.statusCode === 404) {
      const problem = problemDetails(request, 404, 'Not Found', 'Resource not found');
      return reply.status(404).type('application/problem+json').send(problem);
    }

    if (error.statusCode === 429) {
      const problem = problemDetails(request, 429, 'Too Many Requests', 'Rate limit exceeded');
      return reply.status(429).type('application/problem+json').send(problem);
    }

    // Unknown errors: log server-side, return a generic 500 (NFR2.5).
    request.log.error({ err: error }, 'Unhandled error');
    const problem = problemDetails(request, 500, 'Internal Server Error', 'Internal server error');
    return reply.status(500).type('application/problem+json').send(problem);
  });

  app.setNotFoundHandler((request: FastifyRequest, reply: FastifyReply) => {
    const problem = problemDetails(request, 404, 'Not Found', 'Resource not found');
    void reply.status(404).type('application/problem+json').send(problem);
  });
}
