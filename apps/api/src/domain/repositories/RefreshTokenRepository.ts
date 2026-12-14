import type { RefreshToken } from '../entities/User.js';

/** A stored refresh token that is still usable: unconsumed and unexpired (UC3 step 3). */
export type ActiveRefreshToken = RefreshToken;

/** Row mapper shared by concrete repositories. */
export function mapRefreshTokenRow(row: Record<string, unknown>): RefreshToken {
  return {
    tokenHash: row['token_hash'] as string,
    userId: row['user_id'] as string,
    expiresAt: new Date(row['expires_at'] as string),
    consumed: row['consumed'] as boolean,
    rotatedFrom: (row['rotated_from'] as string | null) ?? null,
    createdAt: new Date(row['created_at'] as string),
  };
}

/**
 * Data access for the `refresh_tokens` table. All SQL is parameterized
 * (SR4.3/NFR2.6).
 *
 * Lookup note: bcrypt hashes are salted, so the hash of a presented token
 * cannot be computed twice for equality lookup. Candidate rows are selected
 * per user (unconsumed, unexpired) and the caller verifies each with
 * `bcrypt.compare` — see `TokenStore`.
 */
export interface RefreshTokenRepository {
  /** Inserts a new refresh-token hash row. */
  insert(token: {
    tokenHash: string;
    userId: string;
    expiresAt: Date;
    rotatedFrom: string | null;
  }): Promise<void>;

  /** Returns the user's unconsumed, unexpired refresh tokens (UC3 step 2). */
  findActiveByUserId(userId: string): Promise<ActiveRefreshToken[]>;

  /** Marks a token hash as consumed so it can no longer be used (BR1.3). */
  markConsumed(tokenHash: string): Promise<void>;

  /**
   * Transactional rotation helper (BR1.3, SD2.2): within one transaction,
   * marks the previous token consumed and inserts the new token with
   * `rotated_from` = previous hash. Either both happen or neither does.
   */
  rotate(params: {
    consumedTokenHash: string;
    newToken: { tokenHash: string; userId: string; expiresAt: Date };
  }): Promise<void>;
}
