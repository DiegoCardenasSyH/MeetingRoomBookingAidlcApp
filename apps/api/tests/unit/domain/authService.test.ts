import { describe, expect, it } from 'vitest';
import {
  FakeUserRepository,
  FakeRefreshTokenRepository,
  buildServiceStack,
} from '../helpers/serviceStack.js';
import {
  AccountLockedError,
  InvalidRefreshTokenError,
} from '../../../src/domain/errors/AuthErrors.js';
import { bcryptHash, testUsers } from '../../fixtures/users.js';

const employee = testUsers[0]!;

/** Builds the AuthService over in-memory fakes with an injectable clock. */
async function buildAuthService(clock: { now: Date }): Promise<{
  service: ReturnType<typeof buildServiceStack>['authService'];
  users: FakeUserRepository;
  refreshTokens: FakeRefreshTokenRepository;
}> {
  const users = new FakeUserRepository();
  users.now = clock.now.getTime();
  await users.seed({
    employeeId: employee.employeeId,
    email: employee.email,
    displayName: employee.displayName,
    role: employee.role,
    passwordHash: await bcryptHash(employee.password),
    failedLoginAttempts: 0,
    lockedUntil: null,
    createdAt: clock.now,
  });
  const refreshTokens = new FakeRefreshTokenRepository();
  const { authService } = buildServiceStack({ users, refreshTokens, now: () => clock.now });
  return { service: authService, users, refreshTokens };
}

describe('AuthService — refresh rotation (BR1.3)', () => {
  it('rotation consumes the old token and issues a new one linked by rotated_from', async () => {
    const clock = { now: new Date('2026-12-14T10:00:00Z') };
    const { service, refreshTokens } = await buildAuthService(clock);

    const login = await service.login(employee.employeeId, employee.password);
    const oldRow = [...refreshTokens.rows.values()].find((row) => !row.consumed);
    expect(oldRow).toBeDefined();

    // A second later, the refresh is served: new tokens are freshly issued.
    clock.now = new Date(clock.now.getTime() + 1000);
    const refreshed = await service.refresh(login.refreshToken);

    expect(refreshed.refreshToken).not.toBe(login.refreshToken);
    expect(refreshed.accessToken).not.toBe(login.accessToken);
    const active = await refreshTokens.findActiveByUserId(employee.employeeId);
    expect(active).toHaveLength(1);
    expect(active[0]!.rotatedFrom).toBe(oldRow!.tokenHash);
    const oldAfter = refreshTokens.rows.get(oldRow!.tokenHash);
    expect(oldAfter?.consumed).toBe(true);
  });

  it('rejects reuse of an already-consumed refresh token', async () => {
    const clock = { now: new Date('2026-12-14T10:00:00Z') };
    const { service } = await buildAuthService(clock);

    const login = await service.login(employee.employeeId, employee.password);
    await service.refresh(login.refreshToken); // consumes it

    await expect(service.refresh(login.refreshToken)).rejects.toBeInstanceOf(
      InvalidRefreshTokenError,
    );
  });

  it('permits multiple concurrent sessions — no session limit is enforced (BR1.6)', async () => {
    const clock = { now: new Date('2026-12-14T10:00:00Z') };
    const { service } = await buildAuthService(clock);

    // Two independent logins for the same user both succeed and both hold
    // live refresh tokens; the second login is never blocked.
    const first = await service.login(employee.employeeId, employee.password);
    const second = await service.login(employee.email, employee.password);
    expect(first.refreshToken).not.toBe(second.refreshToken);
    await expect(service.refresh(second.refreshToken)).resolves.toMatchObject({
      user: { employeeId: employee.employeeId },
    });
  });
});

describe('AuthService — account lockout (SR4.1)', () => {
  it('locks the account after 5 failed attempts and blocks login for 15 minutes', async () => {
    const clock = { now: new Date('2026-12-14T10:00:00Z') };
    const { service } = await buildAuthService(clock);

    // Five wrong-password attempts drive the counter to the threshold.
    for (let i = 0; i < 5; i += 1) {
      await expect(service.login(employee.employeeId, 'wrong-password')).rejects.toThrow();
    }

    // Even the CORRECT password is now rejected by the lockout gate.
    await expect(service.login(employee.employeeId, employee.password)).rejects.toBeInstanceOf(
      AccountLockedError,
    );

    // After the 15-minute lockout window the account unlocks.
    clock.now = new Date(clock.now.getTime() + 16 * 60 * 1000);
    const login = await service.login(employee.employeeId, employee.password);
    expect(login.user.employeeId).toBe(employee.employeeId);
  });
});

describe('AuthService — token validation cache (CD1.1)', () => {
  it('a cache hit skips the DB user re-check while the signature is still verified', async () => {
    const clock = { now: new Date('2026-12-14T10:00:00Z') };
    const { service, users } = await buildAuthService(clock);

    const login = await service.login(employee.employeeId, employee.password);
    users.findByIdCalls = 0;

    const first = await service.validateToken(login.accessToken);
    expect(first).toEqual({ success: true, userId: employee.employeeId, role: 'employee' });
    expect(users.findByIdCalls).toBe(1);

    const second = await service.validateToken(login.accessToken);
    expect(second).toEqual(first);
    expect(users.findByIdCalls).toBe(1); // cache hit: no second DB lookup

    // A garbage token is still classified without touching the cache path.
    const bad = await service.validateToken('garbage');
    expect(bad).toEqual({ success: false, error: 'MALFORMED_TOKEN' });
  });
});
