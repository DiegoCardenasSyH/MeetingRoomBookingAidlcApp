/**
 * Domain entity mirroring the `users` table (FR1.3, entities.md).
 */
export interface User {
  readonly employeeId: string;
  readonly email: string;
  readonly displayName: string;
  readonly role: 'employee' | 'admin';
  /** bcrypt hash — never a plaintext password (BR1.4). */
  readonly passwordHash: string;
  readonly failedLoginAttempts: number;
  readonly lockedUntil: Date | null;
  readonly createdAt: Date;
}

/**
 * Domain entity mirroring the `refresh_tokens` table (BR1.3, entities.md).
 * `tokenHash` is the bcrypt hash of the refresh token JWT; the plaintext
 * token is never persisted.
 */
export interface RefreshToken {
  readonly tokenHash: string;
  readonly userId: string;
  readonly expiresAt: Date;
  readonly consumed: boolean;
  readonly rotatedFrom: string | null;
  readonly createdAt: Date;
}
