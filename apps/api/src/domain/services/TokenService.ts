import { SignJWT, jwtVerify, decodeJwt, type JWTPayload } from 'jose';
import { randomUUID } from 'node:crypto';
import { TokenValidationError } from '../errors/AuthErrors.js';

/** Clock injection point — tests drive expiry/lockout windows with a fake clock instead of sleeping. */
export type Clock = () => Date;

export const systemClock: Clock = () => new Date();

/** Claims carried by an access token. */
export interface AccessTokenClaims {
  readonly sub: string;
  readonly role: 'employee' | 'admin';
  readonly exp: number;
}

/** Successful verification result. */
export interface VerifiedToken {
  readonly sub: string;
  readonly role: string | undefined;
  readonly exp: number;
  readonly payload: JWTPayload;
}

export type VerifyOutcome =
  | { valid: true; token: VerifiedToken }
  | { valid: false; error: 'INVALID_TOKEN' | 'EXPIRED_TOKEN' | 'MALFORMED_TOKEN' };

/**
 * Pure JWT sign/verify service (BR1.1, SD1.1).
 *
 * - HS256 signing with `jose`; secrets come from the `JWT_SECRETS` list.
 * - Signing always uses `secrets[0]` (the current secret).
 * - Verification tries every secret in the list, honouring the rotation
 *   overlap window (SD1.2): tokens signed with the previous secret stay
 * verifiable for one refresh-TTL after a rotation deploy.
 * - `iss` and `aud` are checked on every verification; validation consults
 *   signature + expiry + iss/aud only — no revocation list exists (BR1.5).
 * - Expiry failures are typed: EXPIRED_TOKEN vs INVALID_TOKEN vs
 *   MALFORMED_TOKEN (SD1.1). REVOKED_TOKEN is never produced (BR1.5).
 */
export class TokenService {
  private readonly keys: Uint8Array[];
  private readonly issuer: string;
  private readonly audience: string;
  private readonly accessTtlSeconds: number;
  private readonly refreshTtlSeconds: number;
  private readonly now: Clock;

  constructor(params: {
    secrets: readonly string[];
    issuer: string;
    audience: string;
    accessTtlSeconds: number;
    refreshTtlSeconds: number;
    now?: Clock;
  }) {
    if (params.secrets.length === 0) {
      throw new Error('TokenService requires at least one JWT secret');
    }
    this.keys = params.secrets.map((secret) => new TextEncoder().encode(secret));
    this.issuer = params.issuer;
    this.audience = params.audience;
    this.accessTtlSeconds = params.accessTtlSeconds;
    this.refreshTtlSeconds = params.refreshTtlSeconds;
    this.now = params.now ?? systemClock;
  }

  /**
   * Signs an access token: `sub` = employee ID, `role` claim, `exp` =
   * now + 15 minutes (BR1.2), signed with the current secret (BR1.1).
   */
  async signAccessToken(claims: { userId: string; role: 'employee' | 'admin' }): Promise<string> {
    const nowSec = Math.floor(this.now().getTime() / 1000);
    return new SignJWT({ role: claims.role })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(claims.userId)
      .setIssuedAt(nowSec)
      .setExpirationTime(nowSec + this.accessTtlSeconds)
      .setIssuer(this.issuer)
      .setAudience(this.audience)
      .sign(this.keys[0] as Uint8Array);
  }

  /**
   * Signs a refresh token: a separate HS256 JWT with `typ: refresh`, a unique
   * `jti` (so two tokens issued in the same second are never identical) and
   * `exp` = now + 7 days (SR1.1). The plaintext JWT is bcrypt-hashed before
   * storage (BR1.4).
   */
  async signRefreshToken(claims: { userId: string }): Promise<string> {
    const nowSec = Math.floor(this.now().getTime() / 1000);
    return new SignJWT({ typ: 'refresh', jti: randomUUID() })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(claims.userId)
      .setIssuedAt(nowSec)
      .setExpirationTime(nowSec + this.refreshTtlSeconds)
      .setIssuer(this.issuer)
      .setAudience(this.audience)
      .sign(this.keys[0] as Uint8Array);
  }

  /**
   * Verifies a JWT against every configured secret (SD1.2), checking
   * signature, expiry, issuer and audience (BR1.1, BR1.5). Classifies failure
   * as MALFORMED (not a JWT), EXPIRED (expired claim) or INVALID (anything
   * else, including wrong signature / wrong iss / wrong aud).
   */
  async verify(token: string): Promise<VerifyOutcome> {
    // Malformed input: decode first so garbage is classified precisely.
    try {
      decodeJwt(token);
    } catch {
      return { valid: false, error: 'MALFORMED_TOKEN' };
    }

    let sawExpired = false;
    for (const key of this.keys) {
      try {
        const { payload } = await jwtVerify(token, key, {
          issuer: this.issuer,
          audience: this.audience,
          currentDate: this.now(),
          algorithms: ['HS256'],
        });
        return {
          valid: true,
          token: {
            sub: payload.sub as string,
            role: payload['role'] as string | undefined,
            exp: payload.exp as number,
            payload,
          },
        };
      } catch (error) {
        if (error instanceof Error && error.name === 'JWTExpired') {
          sawExpired = true;
        }
        // Try the next secret in the overlap window (SD1.2).
      }
    }
    return { valid: false, error: sawExpired ? 'EXPIRED_TOKEN' : 'INVALID_TOKEN' };
  }

  /**
   * Validates access-token claims and narrows the payload: subject must be
   * present and `role` must be one of the two known roles (SD3.2).
   */
  async verifyAccessToken(token: string): Promise<AccessTokenClaims> {
    const outcome = await this.verify(token);
    if (!outcome.valid) {
      throw new TokenValidationError(outcome.error);
    }
    const role = outcome.token.role;
    if (!outcome.token.sub || (role !== 'employee' && role !== 'admin')) {
      throw new TokenValidationError('INVALID_TOKEN', 'Access token claims are incomplete');
    }
    return { sub: outcome.token.sub, role, exp: outcome.token.exp };
  }
}
