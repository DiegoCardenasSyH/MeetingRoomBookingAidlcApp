import { describe, expect, it } from 'vitest';
import type pg from 'pg';
import { buildApp } from '../../../src/app.js';
import { AuthMetrics } from '../../../src/adapters/observability/metrics.js';
import { createMetricsHooks, RoomMetrics } from '../../../src/adapters/observability/metricsHooks.js';
import { createLogger } from '../../../src/adapters/observability/logger.js';
import { createAuthMiddleware } from '../../../src/adapters/http/middleware/authMiddleware.js';
import { RoomService } from '../../../src/domain/services/RoomService.js';
import {
  FakeUserRepository,
  FakeRefreshTokenRepository,
  buildServiceStack,
} from '../helpers/serviceStack.js';
import { FakeRoomRepository } from '../helpers/fakeRoomRepository.js';
import { bcryptHash, testUsers } from '../../fixtures/users.js';

/** Config used by every API test; no real network listeners are opened (inject). */
const config = {
  PORT: 0,
  HOST: '127.0.0.1',
  NODE_ENV: 'test' as const,
  DATABASE_URL: 'postgresql://irrelevant',
  DB_POOL_SIZE: 1,
  DB_SSL: false,
  JWT_SECRETS: ['api-test-secret-0123456789abcdef0123456789'],
  JWT_ACCESS_TTL_SECONDS: 900,
  JWT_REFRESH_TTL_SECONDS: 604_800,
  JWT_ISSUER: 'meeting-room-booking',
  JWT_AUDIENCE: 'meeting-room-booking-api',
  BCRYPT_COST: 12,
  LOCKOUT_MAX_ATTEMPTS: 5,
  LOCKOUT_DURATION_MINUTES: 15,
  LOG_LEVEL: 'error' as const,
  TOKEN_VALIDATION_CACHE_TTL_SECONDS: 300,
  TOKEN_VALIDATION_CACHE_MAX_ENTRIES: 1000,
  AUDIT_LOG_TABLE: 'audit_log',
};

const logger = createLogger(config);
const employee = testUsers[0]!;

/** Builds the app under test with the in-memory fakes behind a real AuthService. */
async function buildTestApp(poolOverride?: pg.Pool) {
  const metrics = new AuthMetrics();
  const users = new FakeUserRepository();
  await users.seed({
    employeeId: employee.employeeId,
    email: employee.email,
    displayName: employee.displayName,
    role: employee.role,
    passwordHash: await bcryptHash(employee.password),
    failedLoginAttempts: 0,
    lockedUntil: null,
    createdAt: new Date(),
  });
  const stack = buildServiceStack({
    users,
    refreshTokens: new FakeRefreshTokenRepository(),
    metrics: createMetricsHooks(metrics),
  });
  const authService = stack.authService;

  const pool =
    poolOverride ??
    ({
      query: async () => ({ rows: [{ '?column?': 1 }], rowCount: 1 }),
    } as unknown as pg.Pool);

  const app = await buildApp({
    config,
    logger,
    pool,
    metrics,
    authService,
    roomService: new RoomService({ roomRepository: new FakeRoomRepository() }),
    roomRepository: new FakeRoomRepository(),
    roomMetrics: new RoomMetrics(metrics.registry),
  });
  // A protected probe route exercising the auth middleware (UC4 boundary).
  app.get('/probe', { preHandler: [createAuthMiddleware(authService)] }, async (request) => ({
    userId: request.user?.userId ?? null,
    role: request.user?.role ?? null,
  }));
  return { app, metrics, users };
}

describe('auth API (Fastify inject)', () => {
  it('POST /auth/login returns 200 with accessToken, refreshToken and user on the happy path', async () => {
    const { app } = await buildTestApp();
    const response = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { employeeId: employee.employeeId, password: employee.password },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.accessToken).toBeTruthy();
    expect(body.refreshToken).toBeTruthy();
    expect(body.user).toEqual({
      employeeId: employee.employeeId,
      displayName: employee.displayName,
      role: 'employee',
    });
  });

  it('POST /auth/login returns 401 with a generic body for a wrong password', async () => {
    const { app } = await buildTestApp();
    const response = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { employeeId: employee.employeeId, password: 'definitely-wrong' },
    });
    expect(response.statusCode).toBe(401);
    const body = response.json();
    expect(body.title).toBe('Unauthorized');
    expect(body.detail).toBe('Authentication failed');
  });

  it('POST /auth/login returns 401 for a locked account with the same generic body', async () => {
    const { app } = await buildTestApp();
    for (let i = 0; i < 5; i += 1) {
      await app.inject({
        method: 'POST',
        url: '/auth/login',
        payload: { employeeId: employee.employeeId, password: 'definitely-wrong' },
      });
    }
    const lockedResponse = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { employeeId: employee.employeeId, password: employee.password },
    });
    expect(lockedResponse.statusCode).toBe(401);
    expect(lockedResponse.json().detail).toBe('Authentication failed');
  });

  it('POST /auth/refresh returns 200 with a new token pair on the happy path', async () => {
    const { app } = await buildTestApp();
    const login = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { employeeId: employee.employeeId, password: employee.password },
    });
    const loginBody = login.json();

    const refreshed = await app.inject({
      method: 'POST',
      url: '/auth/refresh',
      payload: { refreshToken: loginBody.refreshToken },
    });
    expect(refreshed.statusCode).toBe(200);
    const refreshedBody = refreshed.json();
    expect(refreshedBody.accessToken).toBeTruthy();
    expect(refreshedBody.refreshToken).toBeTruthy();
    expect(refreshedBody.refreshToken).not.toBe(loginBody.refreshToken);
  });

  it('POST /auth/refresh returns 401 when the refresh token was already consumed', async () => {
    const { app } = await buildTestApp();
    const login = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { employeeId: employee.employeeId, password: employee.password },
    });
    const refreshToken = login.json().refreshToken;
    await app.inject({ method: 'POST', url: '/auth/refresh', payload: { refreshToken } });

    const reused = await app.inject({
      method: 'POST',
      url: '/auth/refresh',
      payload: { refreshToken },
    });
    expect(reused.statusCode).toBe(401);
    expect(reused.json().title).toBe('Unauthorized');
  });

  it('a protected route returns 401 without a Bearer token', async () => {
    const { app } = await buildTestApp();
    const response = await app.inject({ method: 'GET', url: '/probe' });
    expect(response.statusCode).toBe(401);
    expect(response.json().title).toBe('Unauthorized');
  });

  it('GET /health/ready returns 503 when the database is unreachable', async () => {
    const failingPool = {
      query: async () => {
        throw new Error('connection refused');
      },
    } as unknown as pg.Pool;
    const { app } = await buildTestApp(failingPool);
    const response = await app.inject({ method: 'GET', url: '/health/ready' });
    expect(response.statusCode).toBe(503);
    expect(response.json().title).toBe('Service Unavailable');
  });

  it('GET /metrics exposes the auth_ counter catalogue (OD2.1)', async () => {
    const { app } = await buildTestApp();
    // Generate a couple of counter events first.
    await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { employeeId: employee.employeeId, password: employee.password },
    });
    const response = await app.inject({ method: 'GET', url: '/metrics' });
    expect(response.statusCode).toBe(200);
    const text = response.body;
    expect(text).toContain('auth_login_attempts_total');
    expect(text).toMatch(/auth_login_attempts_total\{result="success"\}\s+\d+/);
    expect(text).toContain('auth_token_validations_total');
    expect(text).toContain('auth_lockout_total');
  });
});
