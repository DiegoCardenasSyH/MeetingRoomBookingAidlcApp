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
import type { RoomServiceV1 } from '../../../src/domain/contracts/RoomServiceV1.js';
import type { AuditServiceV1 } from '../../../src/audit/audit.service.js';
import type { QueryExecutor } from '../../../src/domain/repositories/RoomRepository.js';
import { RoomService as RealRoomService } from '../../../src/domain/services/RoomService.js';
import { ConfigService } from '../../../src/domain/services/ConfigService.js';
import { BookingService } from '../../../src/domain/services/BookingService.js';
import { AvailabilityService } from '../../../src/domain/services/AvailabilityService.js';
import { FakeRoomRepository } from '../helpers/fakeRoomRepository.js';
import { FakeBookingRepository } from '../helpers/fakeBookingRepository.js';
import { FakeConfigRepository } from '../helpers/fakeConfigRepository.js';
import {
  EMPLOYEE_1,
  EMPLOYEE_2,
  ROOM_A,
  TEST_NOW,
  confirmedBooking,
  monday,
} from '../../fixtures/bookings.js';

/**
 * Booking API endpoint tests (plan Step 10, Fastify inject — no network).
 * Auth is stubbed at the Contract 1 boundary; repositories are in-memory
 * fakes, so the HTTP mapping (401/400/429/403/404, rate-limit headers,
 * scoping) is exercised through the real domain services.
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
const employeeAuth = new StubAuthService({ success: true, userId: EMPLOYEE_1, role: 'employee' });
const unauthenticatedAuth = new StubAuthService({ success: false, error: 'INVALID_TOKEN' });
const bearer = { authorization: 'Bearer stub-token' };

const stubRoomCollaborator: RoomServiceV1 = {
  getRooms: async () => [
    { roomId: ROOM_A, name: 'Sala A', capacity: 8, location: 'Floor 1', status: 'active' },
  ],
  getBookings: async () => [],
};

const stubAudit: (conn: QueryExecutor) => AuditServiceV1 = () => ({
  logEvent: async () => {},
});

async function buildBookingTestApp(authService: AuthServiceV1) {
  const metrics = new AuthMetrics();
  const bookingRepo = new FakeBookingRepository();
  const configRepo = new FakeConfigRepository();
  const configService = new ConfigService({
    configRepository: configRepo,
    now: () => TEST_NOW.getTime(),
  });
  const bookingService = new BookingService({
    bookingRepository: bookingRepo,
    configService,
    roomService: stubRoomCollaborator,
    auditFor: stubAudit,
    logger,
    now: () => TEST_NOW,
  });
  const availabilityService = new AvailabilityService({
    roomService: stubRoomCollaborator,
    configService,
    logger,
    now: () => TEST_NOW,
  });
  const bookingMetrics = new BookingMetrics(metrics.registry);
  const app = await buildApp({
    config,
    logger,
    pool: { query: async () => ({ rows: [], rowCount: 0 }) } as unknown as pg.Pool,
    metrics,
    authService: authService as unknown as AuthService,
    roomService: new RealRoomService({ roomRepository: new FakeRoomRepository() }),
    roomRepository: new FakeRoomRepository(),
    roomMetrics: new RoomMetrics(metrics.registry),
    bookingService,
    availabilityService,
    configService,
    bookingMetrics,
  });
  return { app, bookingRepo, configRepo, bookingMetrics };
}

function createBody() {
  return {
    roomId: ROOM_A,
    startTime: monday(9).toISOString(),
    endTime: monday(10).toISOString(),
  };
}

describe('booking API (Fastify inject)', () => {
  it('POST /bookings returns 401 without a valid token (BR1.1)', async () => {
    const { app } = await buildBookingTestApp(unauthenticatedAuth);
    const response = await app.inject({
      method: 'POST',
      url: '/bookings',
      headers: { 'idempotency-key': crypto.randomUUID() },
      payload: createBody(),
    });
    expect(response.statusCode).toBe(401);
    expect(response.headers['content-type']).toContain('application/problem+json');
  });

  it('POST /bookings creates a booking with a valid key and returns 201 (US4.1)', async () => {
    const { app, bookingRepo } = await buildBookingTestApp(employeeAuth);
    const response = await app.inject({
      method: 'POST',
      url: '/bookings',
      headers: { 'idempotency-key': crypto.randomUUID(), ...bearer },
      payload: createBody(),
    });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ roomId: ROOM_A, status: 'confirmed' });
    expect(bookingRepo.store.size).toBe(1);
  });

  it('POST /bookings rejects a missing or non-UUID Idempotency-Key with a 400 (BR1.5, SEC-u4.3)', async () => {
    const { app } = await buildBookingTestApp(employeeAuth);
    const missing = await app.inject({ method: 'POST', url: '/bookings', headers: bearer, payload: createBody() });
    expect(missing.statusCode).toBe(400);
    const invalid = await app.inject({
      method: 'POST',
      url: '/bookings',
      headers: { 'idempotency-key': 'not-a-uuid', ...bearer },
      payload: createBody(),
    });
    expect(invalid.statusCode).toBe(400);
  });

  it('answers 429 with X-RateLimit-* headers when the per-user limit is hit within the window (NFR2.3, Q2)', async () => {
    const { app } = await buildBookingTestApp(employeeAuth);
    // The limiter runs in the preHandler, so invalid bodies still count
    // against the window without creating bookings.
    let last;
    for (let i = 0; i < 11; i += 1) {
      last = await app.inject({
        method: 'POST',
        url: '/bookings',
        headers: { 'idempotency-key': crypto.randomUUID(), ...bearer },
        payload: {},
      });
    }
    expect(last?.statusCode).toBe(429);
    expect(last?.headers['x-ratelimit-limit']).toBe('10');
    expect(last?.headers['x-ratelimit-remaining']).toBe('0');
    expect(Number(last?.headers['x-ratelimit-reset'])).toBeGreaterThan(0);
    expect(last?.json().title).toBe('Too Many Requests');
  });

  it('GET /bookings returns 401 without a valid token (BR1.1)', async () => {
    const { app } = await buildBookingTestApp(unauthenticatedAuth);
    const response = await app.inject({ method: 'GET', url: '/bookings' });
    expect(response.statusCode).toBe(401);
  });

  it('GET /bookings scopes an employee list to their own bookings (BR5.1)', async () => {
    const { app, bookingRepo } = await buildBookingTestApp(employeeAuth);
    const own = confirmedBooking({ userId: EMPLOYEE_1, startTime: monday(9), endTime: monday(10) });
    const other = confirmedBooking({ userId: EMPLOYEE_2, startTime: monday(11), endTime: monday(12) });
    bookingRepo.store.set(own.bookingId, own);
    bookingRepo.store.set(other.bookingId, other);
    const response = await app.inject({ method: 'GET', url: '/bookings', headers: bearer });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.pagination).toEqual({ page: 1, pageSize: 20, total: 1 });
    expect(body.bookings).toHaveLength(1);
    expect(body.bookings[0].userId).toBe(EMPLOYEE_1);
  });

  it('DELETE /bookings/{id} answers 404 for an unknown booking (BR5.2)', async () => {
    const { app } = await buildBookingTestApp(adminAuth);
    const response = await app.inject({
      method: 'DELETE',
      url: `/bookings/${crypto.randomUUID()}`,
      headers: bearer,
    });
    expect(response.statusCode).toBe(404);
    expect(response.json().title).toBe('Not Found');
  });
});
