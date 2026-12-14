import { describe, expect, it } from 'vitest';
import type pg from 'pg';
import { buildApp } from '../../../src/app.js';
import { AuthMetrics } from '../../../src/adapters/observability/metrics.js';
import { RoomMetrics } from '../../../src/adapters/observability/metricsHooks.js';
import { createLogger } from '../../../src/adapters/observability/logger.js';
import type { AuthServiceV1, AuthResult } from '../../../src/domain/contracts/AuthServiceV1.js';
import type { AuthService } from '../../../src/domain/services/AuthService.js';
import { RoomService } from '../../../src/domain/services/RoomService.js';
import { FakeRoomRepository } from '../helpers/fakeRoomRepository.js';
import { testRooms, blockingBooking, TEST_NOW } from '../../fixtures/rooms.js';

/**
 * Room API endpoint tests (plan Step 10, Fastify inject — no network). Auth is
 * stubbed at the Contract 5 boundary to return the role under test; the
 * repository is the in-memory fake so HTTP mapping is exercised through the
 * real RoomService rule logic.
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
};

const logger = createLogger(config);

/** Contract 5 stub: validateToken resolves to the configured role (or a failure). */
class StubAuthService implements AuthServiceV1 {
  constructor(private readonly result: AuthResult) {}

  async validateToken(): Promise<AuthResult> {
    return this.result;
  }
}

const adminAuth = new StubAuthService({ success: true, userId: 'emp-200', role: 'admin' });
const employeeAuth = new StubAuthService({ success: true, userId: 'emp-100', role: 'employee' });
const bearer = { authorization: 'Bearer stub-token' };

async function buildTestApp(authService: AuthServiceV1, repo = new FakeRoomRepository()) {
  const metrics = new AuthMetrics();
  const roomMetrics = new RoomMetrics(metrics.registry);
  const app = await buildApp({
    config,
    logger,
    pool: { query: async () => ({ rows: [], rowCount: 0 }) } as unknown as pg.Pool,
    metrics,
    authService: authService as unknown as AuthService,
    roomService: new RoomService({ roomRepository: repo, now: () => TEST_NOW }),
    roomRepository: repo,
    roomMetrics,
  });
  return { app, repo, roomMetrics };
}

describe('room API (Fastify inject)', () => {
  it('GET /rooms returns 401 without a valid token (BR2.1)', async () => {
    const { app } = await buildTestApp(employeeAuth);
    const response = await app.inject({ method: 'GET', url: '/rooms' });
    expect(response.statusCode).toBe(401);
    expect(response.json().title).toBe('Unauthorized');
    expect(response.headers['content-type']).toContain('application/problem+json');
  });

  it('GET /rooms returns the pagination envelope; an empty catalog is an empty list with total 0 (WF2.1, AC2.1.3)', async () => {
    const { app } = await buildTestApp(employeeAuth);
    const response = await app.inject({
      method: 'GET',
      url: '/rooms',
      headers: bearer,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ rooms: [], page: 1, pageSize: 20, total: 0 });
  });

  it('GET /rooms?page beyond the last page returns an empty list with the correct total (NFR2.11.2, FR3.6)', async () => {
    const repo = new FakeRoomRepository();
    for (const room of testRooms) {
      repo.rooms.set(room.roomId, room);
    }
    const { app } = await buildTestApp(employeeAuth, repo);
    const response = await app.inject({
      method: 'GET',
      url: '/rooms?page=9&pageSize=2',
      headers: bearer,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ rooms: [], page: 9, pageSize: 2, total: 2 });
  });

  it('GET /rooms/{id} returns 404 for a deactivated room, for every caller (BR2.5, BR2.8, Q2)', async () => {
    const repo = new FakeRoomRepository();
    for (const room of testRooms) {
      repo.rooms.set(room.roomId, room);
    }
    const deactivated = testRooms[2]!;
    const { app } = await buildTestApp(adminAuth, repo);
    const response = await app.inject({
      method: 'GET',
      url: `/rooms/${deactivated.roomId}`,
      headers: bearer,
    });
    expect(response.statusCode).toBe(404);
    expect(response.json().title).toBe('Not Found');
  });

  it('POST /rooms by an employee returns 403 "Admin access required" and creates nothing (BR2.2)', async () => {
    const { app, repo } = await buildTestApp(employeeAuth);
    const response = await app.inject({
      method: 'POST',
      url: '/rooms',
      headers: bearer,
      payload: { name: 'Board Room A', capacity: 10, location: 'Floor 1' },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().detail).toBe('Admin access required');
    expect(repo.rooms.size).toBe(0);
  });

  it('POST /rooms with an invalid body returns 400 listing the validation errors (BR2.7, AC2.3.2)', async () => {
    const { app } = await buildTestApp(adminAuth);
    const response = await app.inject({
      method: 'POST',
      url: '/rooms',
      headers: bearer,
      payload: { name: '', capacity: 5000, location: 'x'.repeat(201) },
    });
    expect(response.statusCode).toBe(400);
    const body = response.json();
    expect(body.errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining('name'),
        expect.stringContaining('capacity'),
        expect.stringContaining('location'),
      ]),
    );
  });

  it('POST /rooms with a duplicate active name returns 409 naming the duplicate (BR2.3, AC2.3.3)', async () => {
    const repo = new FakeRoomRepository();
    await repo.insert({ name: 'Board Room A', capacity: 10, location: 'Floor 1' });
    const { app } = await buildTestApp(adminAuth, repo);
    const response = await app.inject({
      method: 'POST',
      url: '/rooms',
      headers: bearer,
      payload: { name: '  board room a ', capacity: 5, location: 'Floor 3' },
    });
    expect(response.statusCode).toBe(409);
    // AC2.3.3: the body names the duplicate (normalized) name.
    expect(response.json().detail).toMatch(/board room a/i);
  });

  it('PUT /rooms/{id} re-activating into a colliding name returns 409 (BR2.6, BR2.3)', async () => {
    const repo = new FakeRoomRepository();
    for (const room of testRooms) {
      repo.rooms.set(room.roomId, room);
    }
    const deactivated = testRooms[2]!; // named 'Board Room A', deactivated
    const { app } = await buildTestApp(adminAuth, repo);
    const response = await app.inject({
      method: 'PUT',
      url: `/rooms/${deactivated.roomId}`,
      headers: bearer,
      payload: { status: 'active' },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().title).toBe('Conflict');
  });

  it('DELETE /rooms/{id} blocked by unended bookings returns 409 with the blocking list (BR2.4, AC2.5.2)', async () => {
    const repo = new FakeRoomRepository();
    for (const room of testRooms) {
      repo.rooms.set(room.roomId, room);
    }
    const active = testRooms[0]!;
    repo.unendedBookings.set(active.roomId, [blockingBooking]);
    const { app } = await buildTestApp(adminAuth, repo);
    const response = await app.inject({
      method: 'DELETE',
      url: `/rooms/${active.roomId}`,
      headers: bearer,
    });
    expect(response.statusCode).toBe(409);
    const body = response.json();
    expect(body.title).toBe('Conflict');
    expect(body.blockingBookings).toEqual([
      {
        bookingId: blockingBooking.bookingId,
        startTime: blockingBooking.startTime.toISOString(),
        endTime: blockingBooking.endTime.toISOString(),
      },
    ]);
  });

  it('DELETE /rooms/{id} succeeds with 200 and the room disappears from list and detail (WF2.5, BR2.5, AC2.5.1)', async () => {
    const repo = new FakeRoomRepository();
    for (const room of testRooms) {
      repo.rooms.set(room.roomId, room);
    }
    const active = testRooms[0]!;
    const { app } = await buildTestApp(adminAuth, repo);

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/rooms/${active.roomId}`,
      headers: bearer,
    });
    expect(deleted.statusCode).toBe(200);

    const listed = await app.inject({ method: 'GET', url: '/rooms', headers: bearer });
    expect(listed.json().total).toBe(1);
    const detail = await app.inject({
      method: 'GET',
      url: `/rooms/${active.roomId}`,
      headers: bearer,
    });
    expect(detail.statusCode).toBe(404);
  });
});
