import { compare, hash } from '@node-rs/bcrypt';
import type { User } from '../entities/User.js';

/**
 * Credential verification and account-lockout gating (BR1.4, SR4.1, SD1.3).
 *
 * - bcrypt compare/hash via `@node-rs/bcrypt`, cost 12 from configuration.
 * - Plaintext credentials are never logged or persisted.
 * - Lockout gate reads the DB-backed `locked_until` field (SD2.2: single
 *   source of truth across replicas, DB clock).
 */
export class CredentialService {
  private readonly now: () => Date;

  constructor(params: { bcryptCost: number; now?: () => Date }) {
    this.bcryptCost = params.bcryptCost;
    this.now = params.now ?? (() => new Date());
  }

  private readonly bcryptCost: number;

  /**
   * Constant-time bcrypt comparison of a presented plaintext credential
   * against a stored hash (BR1.4).
   */
  async verifyPassword(plaintext: string, passwordHash: string): Promise<boolean> {
    return compare(plaintext, passwordHash);
  }

  /** Hashes a plaintext credential or refresh token for storage (BR1.4). */
  async hashSecret(plaintext: string): Promise<string> {
    return hash(plaintext, this.bcryptCost);
  }

  /**
   * Lockout gate: true when `locked_until` is set and still in the future
   * (SR4.1). Expired locks re-open automatically.
   */
  isLocked(user: Pick<User, 'lockedUntil'>, at: Date = this.now()): boolean {
    return user.lockedUntil !== null && user.lockedUntil.getTime() > at.getTime();
  }
}
