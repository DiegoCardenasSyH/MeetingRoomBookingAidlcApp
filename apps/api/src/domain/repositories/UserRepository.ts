import type { User } from '../entities/User.js';

/** Result of an atomic failed-attempt increment (SD2.2). */
export interface LockoutState {
  readonly failedLoginAttempts: number;
  readonly lockedUntil: Date | null;
}

/**
 * Data access for the `users` table. All SQL is parameterized (SR4.3/NFR2.6);
 * no string concatenation anywhere.
 */
export interface UserRepository {
  /** Looks up a user by employee ID or by email (UC1 step 2, FR1.2). Returns null when neither matches. */
  findByEmployeeIdOrEmail(identifier: string): Promise<User | null>;

  /** Looks up a user by employee ID (token validation miss path, CD2.1 step 5). */
  findById(employeeId: string): Promise<User | null>;

  /**
   * Atomically increments `failed_login_attempts` and, when the new count
   * reaches `maxAttempts`, sets `locked_until` to now + durationMinutes
   * (SD2.2: single-statement increment; no read-modify-write race; DB clock).
   */
  recordFailedLogin(
    employeeId: string,
    maxAttempts: number,
    durationMinutes: number,
  ): Promise<LockoutState>;

  /** Resets the lockout state after a successful login (SD2.2). */
  resetLockout(employeeId: string): Promise<void>;
}

/** Simple row mapper used by the concrete repository. */
export function mapUserRow(row: Record<string, unknown>): User {
  return {
    employeeId: row['employee_id'] as string,
    email: row['email'] as string,
    displayName: row['display_name'] as string,
    role: row['role'] as 'employee' | 'admin',
    passwordHash: row['password_hash'] as string,
    failedLoginAttempts: row['failed_login_attempts'] as number,
    lockedUntil: row['locked_until'] ? new Date(row['locked_until'] as string) : null,
    createdAt: new Date(row['created_at'] as string),
  };
}
