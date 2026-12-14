import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import {
  AccountLockedError,
  InvalidCredentialsError,
  InvalidRefreshTokenError,
  TokenValidationError,
} from '../../domain/errors/AuthErrors.js';
import {
  RoomDeactivationBlockedError,
  RoomNameConflictError,
  RoomNotFoundError,
  RoomValidationError,
} from '../../domain/errors/RoomErrors.js';

/**
 * RFC 7807 ProblemDetails payload (Contract 7 error format). The trailing
 * optional members are RFC 7807 extension fields: validation errors
 * (AC2.3.2) and the blocking-booking list (AC2.5.2).
 */
export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance: string;
  errors?: string[];
  blockingBookings?: { bookingId: string; startTime: string; endTime: string }[];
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
      // AC2.3.2: the 400 body lists the validation errors (NFR2.11 boundary).
      const issues = error.issues.map(
        (issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`,
      );
      const problem = problemDetails(request, 400, 'Bad Request', 'Request body is invalid');
      return reply.status(400).type('application/problem+json').send({ ...problem, errors: issues });
    }

    if (error instanceof RoomValidationError) {
      const problem = problemDetails(request, 400, 'Bad Request', error.message);
      return reply
        .status(400)
        .type('application/problem+json')
        .send({ ...problem, errors: [...error.issues] });
    }

    if (error instanceof RoomNameConflictError) {
      // AC2.3.3: the 409 body names the duplicate name.
      const problem = problemDetails(request, 409, 'Conflict', error.message);
      return reply.status(409).type('application/problem+json').send(problem);
    }

    if (error instanceof RoomDeactivationBlockedError) {
      // AC2.5.2: the 409 body carries the list of blocking bookings (IDs and time ranges).
      const problem = problemDetails(request, 409, 'Conflict', error.message);
      return reply.status(409).type('application/problem+json').send({
        ...problem,
        blockingBookings: error.blockingBookings.map((booking) => ({
          bookingId: booking.bookingId,
          startTime: booking.startTime.toISOString(),
          endTime: booking.endTime.toISOString(),
        })),
      });
    }

    if (
      error instanceof RoomNotFoundError ||
      error instanceof InvalidCredentialsError ||
      error instanceof AccountLockedError ||
      error instanceof InvalidRefreshTokenError ||
      error instanceof TokenValidationError
    ) {
      if (error instanceof RoomNotFoundError) {
        const problem = problemDetails(request, 404, 'Not Found', 'Room not found');
        return reply.status(404).type('application/problem+json').send(problem);
      }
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
