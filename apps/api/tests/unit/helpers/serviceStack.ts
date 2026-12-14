import type { User } from '../../../src/domain/entities/User.js';
import type { LockoutState } from '../../../src/domain/repositories/UserRepository.js';
import type { UserRepository } from '../../../src/domain/repositories/UserRepository.js';
import type {
  RefreshTokenRepository,
  ActiveRefreshToken,
} from '../../../src/domain/repositories/RefreshTokenRepository.js';
import { TokenService } from '../../../src/domain/services/TokenService.js';
import { CredentialService } from '../../../src/domain/services/CredentialService.js';
import { TokenStore } from '../../../src/domain/services/TokenStore.js';
import { AuthService } from '../../../src/domain/services/AuthService.js';
import type { AuthMetricsHooks } from '../../../src/domain/services/AuthService.js';
import { LruValidationCache } from '../../../src/domain/services/LruValidationCache.js';

export const TEST_SECRET = 'unit-test-secret-0123456789abcdef0123456789';
export const TEST_ISSUER = 'meeting-room-booking';
export const TEST_AUDIENCE = 'meeting-room-booking-api';

/** In-memory UserRepository fake with DB-like lockout semantics (SD2.2). */
export class FakeUserRepository implements UserRepository {
  private users = new Map<string, User>();
  findByIdCalls = 0;
  /** Epoch milliseconds of "now" for lockout arithmetic; injectable. */
  now = Date.now();

  async seed(user: User): Promise<void> {
    this.users.set(user.employeeId, user);
  }

  async findByEmployeeIdOrEmail(identifier: string): Promise<User | null> {
    for (const user of this.users.values()) {
      if (user.employeeId === identifier || user.email === identifier) {
        return user;
      }
    }
    return null;
  }

  async findById(employeeId: string): Promise<User | null> {
    this.findByIdCalls += 1;
    return this.users.get(employeeId) ?? null;
  }

  async recordFailedLogin(
    employeeId: string,
    maxAttempts: number,
    durationMinutes: number,
  ): Promise<LockoutState> {
    const user = this.users.get(employeeId);
    if (!user) {
      return { failedLoginAttempts: 0, lockedUntil: null };
    }
    const attempts = user.failedLoginAttempts + 1;
    const lockedUntil =
      attempts >= maxAttempts ? new Date(this.now + durationMinutes * 60 * 1000) : user.lockedUntil;
    const updated: User = { ...user, failedLoginAttempts: attempts, lockedUntil };
    this.users.set(employeeId, updated);
    return { failedLoginAttempts: attempts, lockedUntil };
  }

  async resetLockout(employeeId: string): Promise<void> {
    const user = this.users.get(employeeId);
    if (user) {
      this.users.set(employeeId, { ...user, failedLoginAttempts: 0, lockedUntil: null });
    }
  }
}

/** In-memory RefreshTokenRepository fake. */
export class FakeRefreshTokenRepository implements RefreshTokenRepository {
  readonly rows = new Map<string, ActiveRefreshToken>();

  async insert(token: {
    tokenHash: string;
    userId: string;
    expiresAt: Date;
    rotatedFrom: string | null;
  }): Promise<void> {
    this.rows.set(token.tokenHash, {
      tokenHash: token.tokenHash,
      userId: token.userId,
      expiresAt: token.expiresAt,
      consumed: false,
      rotatedFrom: token.rotatedFrom,
      createdAt: new Date(),
    });
  }

  async findActiveByUserId(userId: string): Promise<ActiveRefreshToken[]> {
    return [...this.rows.values()].filter(
      (row) => row.userId === userId && !row.consumed && row.expiresAt.getTime() > Date.now(),
    );
  }

  async markConsumed(tokenHash: string): Promise<void> {
    const row = this.rows.get(tokenHash);
    if (row) {
      this.rows.set(tokenHash, { ...row, consumed: true });
    }
  }

  async rotate(params: {
    consumedTokenHash: string;
    newToken: { tokenHash: string; userId: string; expiresAt: Date };
  }): Promise<void> {
    await this.markConsumed(params.consumedTokenHash);
    await this.insert({ ...params.newToken, rotatedFrom: params.consumedTokenHash });
  }
}

/** Injectable parameters for {@link buildServiceStack}. */
export interface ServiceStackParams {
  users: FakeUserRepository;
  refreshTokens: FakeRefreshTokenRepository;
  /** Injected clock for TokenService/CredentialService/AuthService. */
  now?: () => Date;
  /** Optional metrics hooks wired to the prom-client counters. */
  metrics?: AuthMetricsHooks;
}

/** Builds the full domain service stack over the given fakes. */
export function buildServiceStack(params: ServiceStackParams): {
  tokenService: TokenService;
  credentialService: CredentialService;
  authService: AuthService;
} {
  const now = params.now ?? (() => new Date());
  const tokenService = new TokenService({
    secrets: [TEST_SECRET],
    issuer: TEST_ISSUER,
    audience: TEST_AUDIENCE,
    accessTtlSeconds: 900,
    refreshTtlSeconds: 604_800,
    now,
  });
  const credentialService = new CredentialService({ bcryptCost: 12, now });
  const tokenStore = new TokenStore({
    tokenService,
    credentialService,
    refreshTokenRepository: params.refreshTokens,
  });
  const validationCache = new LruValidationCache({
    maxEntries: 1000,
    ttlSeconds: 300,
    now: () => now().getTime(),
  });
  const authService = new AuthService({
    userRepository: params.users,
    refreshTokenRepository: params.refreshTokens,
    tokenService,
    credentialService,
    tokenStore,
    validationCache,
    lockoutMaxAttempts: 5,
    lockoutDurationMinutes: 15,
    refreshTtlSeconds: 604_800,
    ...(params.metrics ? { metrics: params.metrics } : {}),
    now,
  });
  return { tokenService, credentialService, authService };
}
