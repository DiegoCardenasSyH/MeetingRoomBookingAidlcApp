import { describe, expect, it } from 'vitest';
import type pg from 'pg';
import type { Logger } from 'pino';
import { buildApp } from '../../../src/app.js';
import { AuthMetrics } from '../../../src/adapters/observability/metrics.js';
import { RoomMetrics } from '../../../src/adapters/observability/metricsHooks.js';
import { BookingMetrics } from '../../../src/adapters/observability/bookingMetrics.js';
import { createLogger } from '../../../src/adapters/observability/logger.js';
import type { AuthServiceV1, AuthResult } from '../../../src/domain/contracts/AuthServiceV1.js';
import type { AuthService } from '../../../src/domain/services/AuthService.js';
import { RoomService } from '../../../src/domain/services/RoomService.js';
import type { RoomServiceV1 } from '../../../src/domain/contracts/RoomServiceV1.js';
import { ConfigService } from '../../../src/domain/services/ConfigService.js';
import { BookingService } from '../../../src/domain/services/BookingService.js';
import { AvailabilityService } from '../../../src/domain/services/AvailabilityService.js';
import { FakeRoomRepository } from '../helpers/fakeRoomRepository.js';
import { FakeBookingRepository } from '../helpers/fakeBookingRepository.js';
import { FakeConfigRepository } from '../helpers/fakeConfigRepository.js';
import { ROOM_A, TEST_NOW, monday } from '../../fixtures/bookings.js';

/**
 * Availability API endpoint tests (plan Step 10, Fastify inject — no
 * network). Auth is stubbed at the Contract 1 boundary; the RoomServiceV1
 * collaborator is stubbed, so HTTP mapping is exercised through the real
 * AvailabilityService.
 */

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

const logger = createLogger(config) as unknown as Logger;

class StubAuthService implements AuthServiceV1 {
  constructor(private readonly result: AuthResult) {}
  async validateToken(): Promise<AuthResult> {
    return this.result;
  }
}

const employeeAuth = new StubAuthService({ success: true, userId: 'emp-1', role: 'employee' });
const unauthenticatedAuth = new StubAuthService({ success: false, error: 'INVALID_TOKEN' });
const bearer = { authorization: 'Bearer stub-token' };

const stubRoomCollaborator: RoomServiceV1 = {
  getRooms: async () => [
    { roomId: ROOM_A, name: 'Sala A', capacity: 8, location: 'Floor 1', status: 'active' },
  ],
  getBookings: async () => [],
};

async function buildAvailabilityTestApp(authService: AuthServiceV1) {
  const metrics = new AuthMetrics();
  const configService = new ConfigService({
    configRepository: new FakeConfigRepository(),
    now: () => TEST_NOW.getTime(),
  });
  const bookingMetrics = new BookingMetrics(metrics.registry);
  const app = await buildApp({
    config,
    logger,
    pool: { query: async () => ({ rows: [], rowCount: 0 }) } as unknown as pg.Pool,
    metrics,
    authService: authService as unknown as AuthService,
    roomService: new RoomService({ roomRepository: new FakeRoomRepository() }),
    roomRepository: new FakeRoomRepository(),
    roomMetrics: new RoomMetrics(metrics.registry),
    bookingService: new BookingService({
      bookingRepository: new FakeBookingRepository(),
      configService,
      roomService: stubRoomCollaborator,
      auditFor: () => ({ logEvent: async () => {} }),
      logger,
      now: () => TEST_NOW,
    }),
    availabilityService: new AvailabilityService({
      roomService: stubRoomCollaborator,
      configService,
      logger,
      now: () => TEST_NOW,
    }),
    configService,
    bookingMetrics,
  });
  return { app };
}

describe('availability API (Fastify inject)', () => {
  it('GET /rooms/availability returns 401 without a valid token (BR1.1)', async () => {
    const { app } = await buildAvailabilityTestApp(unauthenticatedAuth);
    const response = await app.inject({
      method: 'GET',
      url: `/rooms/availability?start=${monday(9).toISOString()}&end=${monday(10).toISOString()}`,
    });
    expect(response.statusCode).toBe(401);
    expect(response.headers['content-type']).toContain('application/problem+json');
  });

  it('GET /rooms/availability answers per-room availability for an authenticated caller (US3.1)', async () => {
    const { app } = await buildAvailabilityTestApp(employeeAuth);
    const response = await app.inject({
      method: 'GET',
      url: `/rooms/availability?start=${monday(9).toISOString()}&end=${monday(10).toISOString()}`,
      headers: bearer,
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(Array.isArray(body)).toBe(true);
    expect(body[0]).toMatchObject({ roomId: ROOM_A, available: true });
    expect(body[0].room).toMatchObject({ roomId: ROOM_A, capacity: 8 });
  });
});
