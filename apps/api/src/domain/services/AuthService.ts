import { createHash } from 'node:crypto';
import type {
  AuthServiceV1,
  AuthResult,
  LoginSuccess,
  AuthUser,
} from '../contracts/AuthServiceV1.js';
import type { UserRepository } from '../repositories/UserRepository.js';
import type { RefreshTokenRepository } from '../repositories/RefreshTokenRepository.js';
import type { TokenService, Clock } from './TokenService.js';
import type { CredentialService } from './CredentialService.js';
import type { TokenStore } from './TokenStore.js';
import type { LruValidationCache } from './LruValidationCache.js';
import {
  AccountLockedError,
  InvalidCredentialsError,
  InvalidRefreshTokenError,
  TokenValidationError,
} from '../errors/AuthErrors.js';

/** Tunables for the orchestrating service. */
export interface AuthServiceParams {
  userRepository: UserRepository;
  refreshTokenRepository: RefreshTokenRepository;
  tokenService: TokenService;
  credentialService: CredentialService;
  tokenStore: TokenStore;
  validationCache: LruValidationCache;
  lockoutMaxAttempts: number;
  lockoutDurationMinutes: number;
  refreshTtlSeconds: number;
  metrics?: AuthMetricsHooks;
  now?: Clock;
}

/**
 * Metrics hooks the AuthService reports to. Backed by the prom-client counters
 * in `src/adapters/observability/metrics.ts` (OB2.1); optional so domain unit
 * tests can run without the observability adapter.
 */
export interface AuthMetricsHooks {
  loginAttempt(result: 'success' | 'invalid_credentials' | 'locked'): void;
  lockout(): void;
  tokenValidation(result: 'success' | 'invalid' | 'expired' | 'malformed'): void;
  refreshRotation(): void;
  refreshRejection(): void;
}

/**
 * Orchestrating auth service (LC1–LC3 packaged together): login (UC1/UC2),
 * refresh with rotation (UC3) and token validation (UC4) returning
 * `AuthServiceV1.AuthResult` (Contract 1).
 *
 * Validation cache (CD1.1): a hit skips the DB user re-check, but the JWT
 * signature + expiry are verified locally on every call — never skipped.
 */
export class AuthService implements AuthServiceV1 {
  private readonly now: Clock;

  constructor(private readonly params: AuthServiceParams) {
    this.now = params.now ?? (() => new Date());
  }

  /**
   * UC1/UC2 — employee or admin login. Lookup by employee ID or email,
   * lockout gate, bcrypt verify, then issue an access + refresh token pair.
   *
   * @throws InvalidCredentialsError for unknown users and wrong passwords
   *   alike (generic, NFR2.5).
   * @throws AccountLockedError when the account is locked (SR4.1); the HTTP
   *   adapter maps it to the same generic 401 body.
   */
  async login(identifier: string, password: string): Promise<LoginSuccess> {
    const user = await this.params.userRepository.findByEmployeeIdOrEmail(identifier);
    if (!user) {
      this.params.metrics?.loginAttempt('invalid_credentials');
      throw new InvalidCredentialsError();
    }

    if (user.lockedUntil !== null && user.lockedUntil.getTime() > this.now().getTime()) {
      this.params.metrics?.loginAttempt('locked');
      throw new AccountLockedError();
    }

    const passwordOk = await this.params.credentialService.verifyPassword(
      password,
      user.passwordHash,
    );
    if (!passwordOk) {
      const lockout = await this.params.userRepository.recordFailedLogin(
        user.employeeId,
        this.params.lockoutMaxAttempts,
        this.params.lockoutDurationMinutes,
      );
      if (lockout.lockedUntil !== null) {
        this.params.metrics?.lockout();
      }
      this.params.metrics?.loginAttempt('invalid_credentials');
      throw new InvalidCredentialsError();
    }

    await this.params.userRepository.resetLockout(user.employeeId);
    const issued = await this.issueTokenPair(user.employeeId, user.role);
    this.params.metrics?.loginAttempt('success');

    const authUser: AuthUser = {
      employeeId: user.employeeId,
      displayName: user.displayName,
      role: user.role,
    };
    return { accessToken: issued.accessToken, refreshToken: issued.refreshToken, user: authUser };
  }

  /**
   * UC3 — refresh: verify the presented refresh token, rotate it
   * transactionally (consume old, insert new with `rotated_from`) and issue a
   * new access token. Consumed/unknown/expired tokens are rejected (BR1.3).
   */
  async refresh(presentedRefreshToken: string): Promise<LoginSuccess> {
    try {
      const rotation = await this.params.tokenStore.rotate(
        presentedRefreshToken,
        async (userId) => {
          const token = await this.params.tokenService.signRefreshToken({ userId });
          const expiresAt = new Date(this.now().getTime() + this.params.refreshTtlSeconds * 1000);
          return { token, expiresAt };
        },
      );

      const user = await this.params.userRepository.findById(rotation.userId);
      if (!user) {
        // The token verified but the account no longer exists.
        throw new InvalidRefreshTokenError();
      }

      const accessToken = await this.params.tokenService.signAccessToken({
        userId: user.employeeId,
        role: user.role,
      });
      this.params.metrics?.refreshRotation();
      return {
        accessToken,
        refreshToken: rotation.successorToken,
        user: {
          employeeId: user.employeeId,
          displayName: user.displayName,
          role: user.role,
        },
      };
    } catch (error) {
      if (error instanceof InvalidRefreshTokenError) {
        this.params.metrics?.refreshRejection();
      }
      throw error;
    }
  }

  /**
   * UC4 / Contract 1 — validate a bearer token. Signature + expiry + iss/aud
   * only (BR1.5); REVOKED_TOKEN is never produced. Cache hits skip the DB
   * user re-check (CD1.1) but never the signature verification.
   */
  async validateToken(token: string): Promise<AuthResult> {
    try {
      const claims = await this.params.tokenService.verifyAccessToken(token);
      const cacheKey = sha256(token);

      const cached = this.params.validationCache.get(cacheKey);
      if (cached && cached.tokenExp === claims.exp) {
        this.params.metrics?.tokenValidation('success');
        return { success: true, userId: cached.userId, role: cached.role };
      }

      const user = await this.params.userRepository.findById(claims.sub);
      if (!user) {
        this.params.metrics?.tokenValidation('invalid');
        return { success: false, error: 'INVALID_TOKEN' };
      }

      this.params.validationCache.set(cacheKey, {
        userId: user.employeeId,
        role: claims.role,
        tokenExp: claims.exp,
      });
      this.params.metrics?.tokenValidation('success');
      return { success: true, userId: user.employeeId, role: claims.role };
    } catch (error) {
      if (error instanceof TokenValidationError) {
        const metricResult =
          error.kind === 'EXPIRED_TOKEN'
            ? ('expired' as const)
            : error.kind === 'MALFORMED_TOKEN'
              ? ('malformed' as const)
              : ('invalid' as const);
        this.params.metrics?.tokenValidation(metricResult);
        return { success: false, error: error.kind };
      }
      throw error;
    }
  }

  /** Issues an access + refresh pair and persists the hashed refresh token (UC1 step 7). */
  private async issueTokenPair(
    userId: string,
    role: 'employee' | 'admin',
  ): Promise<{ accessToken: string; refreshToken: string }> {
    const accessToken = await this.params.tokenService.signAccessToken({ userId, role });
    const refreshToken = await this.params.tokenService.signRefreshToken({ userId });
    const tokenHash = await this.params.credentialService.hashSecret(refreshToken);
    const expiresAt = new Date(this.now().getTime() + this.params.refreshTtlSeconds * 1000);
    await this.params.refreshTokenRepository.insert({
      tokenHash,
      userId,
      expiresAt,
      rotatedFrom: null,
    });
    return { accessToken, refreshToken };
  }
}

function sha256(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}
