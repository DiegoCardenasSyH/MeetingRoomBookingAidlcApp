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
import { TEST_NOW } from '../../fixtures/bookings.js';

/**
 * Config API endpoint tests (plan Step 10, Fastify inject — no network).
 * Auth is stubbed at the Contract 1 boundary; the config repository is the
 * in-memory fake, so the admin gate (BR4.2) and the boundary validation are
 * exercised through the real ConfigService.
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

const adminAuth = new StubAuthService({ success: true, userId: 'admin-1', role: 'admin' });
const employeeAuth = new StubAuthService({ success: true, userId: 'emp-1', role: 'employee' });
const bearer = { authorization: 'Bearer stub-token' };

const stubRoomCollaborator: RoomServiceV1 = { getRooms: async () => [], getBookings: async () => [] };

async function buildConfigTestApp(authService: AuthServiceV1) {
  const metrics = new AuthMetrics();
  const configRepo = new FakeConfigRepository();
  const configService = new ConfigService({
    configRepository: configRepo,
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
  return { app, configRepo };
}

describe('config API (Fastify inject)', () => {
  it('PUT /config/business-hours rejects an employee with a 403 (BR4.2)', async () => {
    const { app } = await buildConfigTestApp(employeeAuth);
    const response = await app.inject({
      method: 'PUT',
      url: '/config/business-hours',
      headers: bearer,
      payload: {
        days: ['monday'],
        startTime: '08:00',
        endTime: '18:00',
        timezone: 'UTC',
      },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().title).toBe('Forbidden');
  });

  it('PUT /config/business-hours rejects an invalid timezone with a 400 (BR4.2, SEC-u4.3)', async () => {
    const { app } = await buildConfigTestApp(adminAuth);
    const response = await app.inject({
      method: 'PUT',
      url: '/config/business-hours',
      headers: bearer,
      payload: {
        days: ['monday'],
        startTime: '08:00',
        endTime: '18:00',
        timezone: 'Not/AZone',
      },
    });
    expect(response.statusCode).toBe(400);
  });

  it('PUT /config/business-hours stores a valid admin write (BR4.2)', async () => {
    const { app, configRepo } = await buildConfigTestApp(adminAuth);
    const response = await app.inject({
      method: 'PUT',
      url: '/config/business-hours',
      headers: bearer,
      payload: {
        days: ['saturday'],
        startTime: '09:00',
        endTime: '13:00',
        timezone: 'Europe/Madrid',
      },
    });
    expect(response.statusCode).toBe(200);
    expect(configRepo.businessHours.startTime).toBe('09:00');
  });

  it('PUT /config/rate-limit stores a valid admin write (BR4.4)', async () => {
    const { app, configRepo } = await buildConfigTestApp(adminAuth);
    const response = await app.inject({
      method: 'PUT',
      url: '/config/rate-limit',
      headers: bearer,
      payload: { requestsPerMinute: 20, windowSeconds: 30 },
    });
    expect(response.statusCode).toBe(200);
    expect(configRepo.rateLimit.requestsPerMinute).toBe(20);
  });

  it('GET /config/rate-limit serves the active values to any authenticated caller (BR4.4)', async () => {
    const { app } = await buildConfigTestApp(employeeAuth);
    const response = await app.inject({
      method: 'GET',
      url: '/config/rate-limit',
      headers: bearer,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ configKey: 'rate-limit', requestsPerMinute: 10, windowSeconds: 60 });
  });
});
