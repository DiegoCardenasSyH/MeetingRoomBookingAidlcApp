import type { FastifyInstance } from 'fastify';
import type { AuthService } from '../../../domain/services/AuthService.js';
import {
  loginRequestSchema,
  refreshRequestSchema,
  loginIdentifier,
} from '../schemas/authSchemas.js';

/**
 * Auth routes (UC1–UC3): POST /auth/login and POST /auth/refresh.
 *
 * Errors thrown by the domain service (InvalidCredentialsError,
 * AccountLockedError, InvalidRefreshTokenError) are mapped by the shared
 * error handler to RFC 7807 401 responses with generic messages (NFR2.5).
 */
export function registerAuthRoutes(app: FastifyInstance, authService: AuthService): void {
  app.post('/auth/login', async (request) => {
    const body = loginRequestSchema.parse(request.body);
    const result = await authService.login(loginIdentifier(body), body.password);
    return {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      user: {
        employeeId: result.user.employeeId,
        displayName: result.user.displayName,
        role: result.user.role,
      },
    };
  });

  app.post('/auth/refresh', async (request) => {
    const body = refreshRequestSchema.parse(request.body);
    const result = await authService.refresh(body.refreshToken);
    return {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      user: {
        employeeId: result.user.employeeId,
        displayName: result.user.displayName,
        role: result.user.role,
      },
    };
  });
}
