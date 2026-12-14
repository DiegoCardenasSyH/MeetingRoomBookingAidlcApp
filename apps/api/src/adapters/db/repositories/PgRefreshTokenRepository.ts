import type { Pool } from 'pg';
import type {
  RefreshTokenRepository,
  ActiveRefreshToken,
} from '../../../domain/repositories/RefreshTokenRepository.js';
import { mapRefreshTokenRow } from '../../../domain/repositories/RefreshTokenRepository.js';

/**
 * PostgreSQL implementation of {@link RefreshTokenRepository}. Every
 * statement is parameterized (SR4.3/NFR2.6); rotation is a single
 * transaction so a token is never consumed without its replacement being
 * stored (BR1.3).
 */
export class PgRefreshTokenRepository implements RefreshTokenRepository {
  constructor(private readonly pool: Pool) {}

  async insert(token: {
    tokenHash: string;
    userId: string;
    expiresAt: Date;
    rotatedFrom: string | null;
  }): Promise<void> {
    await this.pool.query(
      `INSERT INTO refresh_tokens (token_hash, user_id, expires_at, consumed, rotated_from)
       VALUES ($1, $2, $3, false, $4);`,
      [token.tokenHash, token.userId, token.expiresAt, token.rotatedFrom],
    );
  }

  async findActiveByUserId(userId: string): Promise<ActiveRefreshToken[]> {
    const result = await this.pool.query(
      `SELECT token_hash, user_id, expires_at, consumed, rotated_from, created_at
       FROM refresh_tokens
       WHERE user_id = $1
         AND consumed = false
         AND expires_at > now()
       ORDER BY created_at DESC;`,
      [userId],
    );
    return result.rows.map((row) => mapRefreshTokenRow(row));
  }

  async markConsumed(tokenHash: string): Promise<void> {
    await this.pool.query('UPDATE refresh_tokens SET consumed = true WHERE token_hash = $1;', [
      tokenHash,
    ]);
  }

  async rotate(params: {
    consumedTokenHash: string;
    newToken: { tokenHash: string; userId: string; expiresAt: Date };
  }): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('UPDATE refresh_tokens SET consumed = true WHERE token_hash = $1;', [
        params.consumedTokenHash,
      ]);
      await client.query(
        `INSERT INTO refresh_tokens (token_hash, user_id, expires_at, consumed, rotated_from)
         VALUES ($1, $2, $3, false, $4);`,
        [
          params.newToken.tokenHash,
          params.newToken.userId,
          params.newToken.expiresAt,
          params.consumedTokenHash,
        ],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
