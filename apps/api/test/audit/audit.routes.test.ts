import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import type { Pool } from 'pg';
import type { Logger } from 'pino';
import { registerErrorHandler } from '../../src/adapters/http/errorHandler.js';
import type { AuthServiceV1, AuthResult } from '../../src/domain/contracts/AuthServiceV1.js';
import { registerAuditRoutes } from '../../src/audit/audit.routes.js';
import { IDS, createTestPool, utc } from './helpers.js';

/**
 * Endpoint-layer tests for GET /audit (plan Step 10, test-after: the route is
 * implemented). `AuthServiceV1` (Contract 6) is stubbed at the route layer
 * per unit-test-instructions.md: admin / employee / invalid-token cases. The
 * route reads committed rows through the pool, so this file commits its seed
 * rows and deletes them in `afterEach` (the only cleanup the committed-seed
 * scenario needs — repository/service tests never commit).
 */
describe('GET /audit', () => {
  let pool: Pool;
  /** Auth stub role for the next request (admin by default). */
  let authRole: 'admin' | 'employee' | 'invalid' = 'admin';

  const authService: AuthServiceV1 = {
    async validateToken(): Promise<AuthResult> {
      if (authRole === 'admin') {
        return { success: true, userId: IDS.adminUser, role: 'admin' };
      }
      if (authRole === 'employee') {
        return { success: true, userId: IDS.userA, role: 'employee' };
      }
      return { success: false, error: 'INVALID_TOKEN' };
    },
  };

  const silentLogger = { info: () => undefined } as unknown as Logger;

  beforeAll(async () => {
    pool = createTestPool();
  });

  afterEach(async () => {
    const client = await pool.connect();
    try {
      await client.query('DELETE FROM audit_log;');
    } finally {
      client.release();
    }
  });

  afterAll(async () => {
    await pool.end();
  });

  function buildApp() {
    const app = Fastify({ logger: false });
    registerErrorHandler(app);
    registerAuditRoutes(app, {
      authService,
      pool,
      logger: silentLogger,
      auditTableName: 'audit_log',
    });
    return app;
  }

  /** GET /audit via inject; the body is returned parsed (inject may deliver it as a JSON string). */
  async function get(query = ''): Promise<{ statusCode: number; body: unknown }> {
    const app = buildApp();
    const response = await app.inject({
      method: 'GET',
      url: `/audit${query}`,
      headers: { authorization: 'Bearer test-token' },
    });
    await app.close();
    return {
      statusCode: response.statusCode,
      body: typeof response.body === 'string' ? JSON.parse(response.body) : response.body,
    };
  }

  /** Commits three rows with distinct actions, rooms and commit times. */
  async function seedCommitted(): Promise<void> {
    const client = await pool.connect();
    try {
      await client.query(
        `INSERT INTO audit_log (user_id, action, room_id, start_time, end_time, idempotency_key, "timestamp")
         VALUES ($1, 'BookingCreated', $2, $3, $4, $5, $6);`,
        [
          IDS.userA,
          IDS.room1,
          utc('2026-12-14T10:00:00Z'),
          utc('2026-12-14T11:00:00Z'),
          IDS.key1,
          utc('2026-12-13T09:00:00Z'),
        ],
      );
      await client.query(
        `INSERT INTO audit_log (user_id, action, room_id, start_time, end_time, cancelled_by, "timestamp")
         VALUES ($1, 'BookingCancelled', $2, $3, $4, $1, $5);`,
        [
          IDS.userA,
          IDS.room1,
          utc('2026-12-14T10:00:00Z'),
          utc('2026-12-14T11:00:00Z'),
          utc('2026-12-14T08:00:00Z'),
        ],
      );
      await client.query(
        `INSERT INTO audit_log (user_id, action, room_id, start_time, end_time, cancelled_by, reason, "timestamp")
         VALUES ($1, 'BookingCancelled', $2, $3, $4, $1, 'Admin override', $5);`,
        [
          IDS.userB,
          IDS.room2,
          utc('2026-12-14T12:00:00Z'),
          utc('2026-12-14T13:00:00Z'),
          utc('2026-12-14T23:59:59Z'),
        ],
      );
    } finally {
      client.release();
    }
  }

  it('returns newest-first paginated entries in the Contract 7 shape for an admin (AC5.3.4)', async () => {
    await seedCommitted();
    authRole = 'admin';
    const response = await get('?page=1&pageSize=2');
    expect(response.statusCode).toBe(200);

    const body = response.body as {
      entries: Array<Record<string, unknown>>;
      pagination: { page: number; pageSize: number; total: number };
    };
    expect(body.entries).toHaveLength(2);
    expect(body.pagination).toEqual({ page: 1, pageSize: 2, total: 3 });

    // Newest first (BR2.1): the admin override cancellation is newest.
    expect(body.entries[0]).toMatchObject({
      userId: IDS.userB,
      action: 'BookingCancelled',
      roomId: IDS.room2,
      cancelledBy: IDS.userB,
      reason: 'Admin override',
    });
    expect(body.entries[0]).not.toHaveProperty('idempotencyKey');
    // Second is the owner self-cancellation: cancelled_by equals the owner,
    // reason stays null, no idempotency key (BR1.7). The creation entry
    // (oldest) falls on page 2 with this pageSize.
    expect(body.entries[1]).toMatchObject({
      action: 'BookingCancelled',
      roomId: IDS.room1,
      cancelledBy: IDS.userA,
    });
    expect(body.entries[1]).not.toHaveProperty('reason');
    expect(body.entries[1]).not.toHaveProperty('idempotencyKey');
  });

  it('rejects an employee token with 403 Forbidden (AC5.3.3, BR1.5)', async () => {
    await seedCommitted();
    authRole = 'employee';
    const response = await get();
    expect(response.statusCode).toBe(403);
    expect(response.body).toMatchObject({
      title: 'Forbidden',
      status: 403,
      detail: 'Admin access required',
    } as Record<string, unknown>);
  });

  it('rejects an invalid action value with 400 (BR2.2)', async () => {
    authRole = 'admin';
    const response = await get('?action=BookingDeleted');
    expect(response.statusCode).toBe(400);
    expect(response.body).toMatchObject({ title: 'Bad Request', status: 400 } as Record<
      string,
      unknown
    >);
  });

  it('rejects invalid paging parameters with 400 (BR2.1)', async () => {
    authRole = 'admin';
    const zeroPage = await get('?page=0');
    expect(zeroPage.statusCode).toBe(400);

    const nonNumeric = await get('?pageSize=many');
    expect(nonNumeric.statusCode).toBe(400);
  });

  it('returns 200 with an empty entries array when nothing matches (WF3 step 7)', async () => {
    authRole = 'admin';
    const response = await get('?userId=99999999-9999-4999-8999-999999999999');
    expect(response.statusCode).toBe(200);
    expect(response.body).toEqual({
      entries: [],
      pagination: { page: 1, pageSize: 50, total: 0 },
    } as Record<string, unknown>);
  });
});
