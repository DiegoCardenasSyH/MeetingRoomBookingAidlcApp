import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startIntegrationDb, type IntegrationDb } from './helpers/db.js';
import { PgUserRepository } from '../../src/adapters/db/repositories/PgUserRepository.js';
import { PgRefreshTokenRepository } from '../../src/adapters/db/repositories/PgRefreshTokenRepository.js';
import { bcryptHash, testUsers } from '../fixtures/users.js';

/**
 * Repository integration tests (plan Step 6, Minimal strategy: one test per
 * data-access behavior) against real PostgreSQL via Testcontainers — no query
 * mocking.
 */
describe('repositories', () => {
  let db: IntegrationDb;
  let pool: pg.Pool;
  let users: PgUserRepository;
  let refreshTokens: PgRefreshTokenRepository;

  beforeAll(async () => {
    db = await startIntegrationDb();
    pool = new pg.Pool({ ...db.connectionParams, max: 5 });
    users = new PgUserRepository(pool);
    refreshTokens = new PgRefreshTokenRepository(pool);
  });

  beforeEach(async () => {
    await db.truncateAll();
    // Seed the fixture users with real bcrypt hashes (cost 12).
    for (const user of testUsers) {
      const hash = await bcryptHash(user.password);
      await db.client.query(
        `INSERT INTO users (employee_id, email, display_name, role, password_hash)
         VALUES ($1, $2, $3, $4, $5);`,
        [user.employeeId, user.email, user.displayName, user.role, hash],
      );
    }
  });

  afterEach(async () => {
    await db.truncateAll();
  });

  afterAll(async () => {
    await pool.end();
    await db.teardown();
  });

  it('findByEmployeeIdOrEmail finds by employee ID and by email, and returns null on a miss', async () => {
    const byId = await users.findByEmployeeIdOrEmail('emp-100');
    expect(byId).not.toBeNull();
    expect(byId?.employeeId).toBe('emp-100');
    expect(byId?.role).toBe('employee');

    const byEmail = await users.findByEmployeeIdOrEmail('admin@example.com');
    expect(byEmail).not.toBeNull();
    expect(byEmail?.employeeId).toBe('emp-200');
    expect(byEmail?.role).toBe('admin');

    const miss = await users.findByEmployeeIdOrEmail('ghost');
    expect(miss).toBeNull();
  });

  it('recordFailedLogin increments atomically under concurrent increments and locks at the threshold', async () => {
    // 6 concurrent increments against the 5-attempt threshold: the atomic
    // single-statement update must never lose an increment (SD2.2).
    const results = await Promise.all(
      Array.from({ length: 6 }, () => users.recordFailedLogin('emp-100', 5, 15)),
    );

    const finalUser = await users.findById('emp-100');
    expect(finalUser?.failedLoginAttempts).toBe(6);
    expect(finalUser?.lockedUntil).not.toBeNull();
    // Exactly one increment crossed the threshold and set the lock window.
    const lockedResults = results.filter((state) => state.lockedUntil !== null);
    expect(lockedResults.length).toBeGreaterThanOrEqual(1);
    const firstToLock = results.find((state) => state.failedLoginAttempts === 5);
    expect(firstToLock?.lockedUntil).not.toBeNull();
  });

  it('markConsumed makes an active refresh token unfindable', async () => {
    await refreshTokens.insert({
      tokenHash: 'hash-to-consume',
      userId: 'emp-100',
      expiresAt: new Date(Date.now() + 60_000),
      rotatedFrom: null,
    });

    const before = await refreshTokens.findActiveByUserId('emp-100');
    expect(before).toHaveLength(1);

    await refreshTokens.markConsumed('hash-to-consume');

    const after = await refreshTokens.findActiveByUserId('emp-100');
    expect(after).toHaveLength(0);
  });

  it('rotate marks the old token consumed and inserts the new one in a single transaction', async () => {
    await refreshTokens.insert({
      tokenHash: 'old-hash',
      userId: 'emp-100',
      expiresAt: new Date(Date.now() + 60_000),
      rotatedFrom: null,
    });

    await refreshTokens.rotate({
      consumedTokenHash: 'old-hash',
      newToken: {
        tokenHash: 'new-hash',
        userId: 'emp-100',
        expiresAt: new Date(Date.now() + 60_000),
      },
    });

    const active = await refreshTokens.findActiveByUserId('emp-100');
    expect(active).toHaveLength(1);
    expect(active[0]?.tokenHash).toBe('new-hash');
    expect(active[0]?.rotatedFrom).toBe('old-hash');

    const oldRow = await db.client.query(
      'SELECT consumed FROM refresh_tokens WHERE token_hash = $1;',
      ['old-hash'],
    );
    expect(oldRow.rows[0]?.consumed).toBe(true);
  });
});
