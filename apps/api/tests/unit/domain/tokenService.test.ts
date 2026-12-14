import { describe, expect, it } from 'vitest';
import { TokenService } from '../../../src/domain/services/TokenService.js';

const SECRET_A = 'secret-a-0123456789abcdef0123456789abcdef'; // ≥32 chars
const SECRET_B = 'secret-b-0123456789abcdef0123456789abcdef';

const baseParams = {
  issuer: 'meeting-room-booking',
  audience: 'meeting-room-booking-api',
  accessTtlSeconds: 900,
  refreshTtlSeconds: 604_800,
};

/**
 * Domain unit tests for the pure JWT service (plan Step 8): sign→verify
 * roundtrip, typed failure classification and secret-rotation overlap.
 * No I/O; the clock is injected rather than slept.
 */
describe('TokenService', () => {
  it('roundtrips a signed access token: verify returns sub, role and exp', async () => {
    const t0 = new Date('2026-12-14T10:00:00Z');
    const service = new TokenService({ ...baseParams, secrets: [SECRET_A], now: () => t0 });

    const token = await service.signAccessToken({ userId: 'emp-100', role: 'employee' });
    const outcome = await service.verify(token);

    expect(outcome.valid).toBe(true);
    if (outcome.valid) {
      expect(outcome.token.sub).toBe('emp-100');
      expect(outcome.token.role).toBe('employee');
      // exp = iat + 15 min (BR1.2)
      expect(outcome.token.exp).toBe(Math.floor(t0.getTime() / 1000) + 900);
    }
  });

  it('returns EXPIRED_TOKEN for a token past its 15-minute expiry', async () => {
    const t0 = new Date('2026-12-14T10:00:00Z');
    let current = t0;
    const service = new TokenService({ ...baseParams, secrets: [SECRET_A], now: () => current });

    const token = await service.signAccessToken({ userId: 'emp-100', role: 'employee' });
    current = new Date(t0.getTime() + 16 * 60 * 1000); // 16 minutes later
    const outcome = await service.verify(token);

    expect(outcome).toEqual({ valid: false, error: 'EXPIRED_TOKEN' });
  });

  it('returns INVALID_TOKEN for a token signed with a different secret', async () => {
    const signer = new TokenService({ ...baseParams, secrets: [SECRET_A] });
    const verifier = new TokenService({ ...baseParams, secrets: [SECRET_B] });

    const token = await signer.signAccessToken({ userId: 'emp-100', role: 'admin' });
    const outcome = await verifier.verify(token);

    expect(outcome).toEqual({ valid: false, error: 'INVALID_TOKEN' });
  });

  it('returns MALFORMED_TOKEN for garbage input', async () => {
    const service = new TokenService({ ...baseParams, secrets: [SECRET_A] });
    const outcome = await service.verify('not-a-jwt-at-all');
    expect(outcome).toEqual({ valid: false, error: 'MALFORMED_TOKEN' });
  });

  it('accepts a token signed with the previous secret during the rotation overlap window (SD1.2)', async () => {
    const t0 = new Date('2026-12-14T10:00:00Z');
    const oldSigner = new TokenService({ ...baseParams, secrets: [SECRET_A], now: () => t0 });
    const token = await oldSigner.signRefreshToken({ userId: 'emp-100' });

    // After rotation the deployed list is [new, previous]; both verify.
    const rotatedVerifier = new TokenService({ ...baseParams, secrets: [SECRET_B, SECRET_A] });
    const outcome = await rotatedVerifier.verify(token);

    expect(outcome.valid).toBe(true);
    if (outcome.valid) {
      expect(outcome.token.sub).toBe('emp-100');
    }

    // Once the previous secret is retired, verification fails as INVALID.
    const retiredVerifier = new TokenService({ ...baseParams, secrets: [SECRET_B] });
    await expect(retiredVerifier.verify(token)).resolves.toEqual({
      valid: false,
      error: 'INVALID_TOKEN',
    });
  });

  it('never produces REVOKED_TOKEN — validation consults no revocation list (BR1.5)', async () => {
    const service = new TokenService({ ...baseParams, secrets: [SECRET_A] });
    const outcomes = await Promise.all([
      service.verify(await service.signAccessToken({ userId: 'u', role: 'employee' })),
      service.verify('garbage'),
    ]);
    for (const outcome of outcomes) {
      if (!outcome.valid) {
        expect(outcome.error).not.toBe('REVOKED_TOKEN');
      }
    }
  });
});
