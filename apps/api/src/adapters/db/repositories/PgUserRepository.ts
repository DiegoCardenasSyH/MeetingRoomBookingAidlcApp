import type { Pool } from 'pg';
import type { UserRepository, LockoutState } from '../../../domain/repositories/UserRepository.js';
import { mapUserRow } from '../../../domain/repositories/UserRepository.js';
import type { User } from '../../../domain/entities/User.js';

/**
 * PostgreSQL implementation of {@link UserRepository}. Every statement is
 * parameterized (SR4.3/NFR2.6). The lockout update is a single atomic
 * statement evaluated on the database clock so it is safe across replicas
 * (SD2.2).
 */
export class PgUserRepository implements UserRepository {
  constructor(private readonly pool: Pool) {}

  async findByEmployeeIdOrEmail(identifier: string): Promise<User | null> {
    const result = await this.pool.query(
      `SELECT employee_id, email, display_name, role, password_hash,
              failed_login_attempts, locked_until, created_at
       FROM users
       WHERE employee_id = $1 OR email = $1
       LIMIT 1;`,
      [identifier],
    );
    const row = result.rows[0];
    return row ? mapUserRow(row) : null;
  }

  async findById(employeeId: string): Promise<User | null> {
    const result = await this.pool.query(
      `SELECT employee_id, email, display_name, role, password_hash,
              failed_login_attempts, locked_until, created_at
       FROM users
       WHERE employee_id = $1
       LIMIT 1;`,
      [employeeId],
    );
    const row = result.rows[0];
    return row ? mapUserRow(row) : null;
  }

  async recordFailedLogin(
    employeeId: string,
    maxAttempts: number,
    durationMinutes: number,
  ): Promise<LockoutState> {
    const result = await this.pool.query(
      `UPDATE users
       SET failed_login_attempts = failed_login_attempts + 1,
           locked_until = CASE
             WHEN failed_login_attempts + 1 >= $2
               THEN now() + make_interval(mins => $3)
             ELSE locked_until
           END
       WHERE employee_id = $1
       RETURNING failed_login_attempts, locked_until;`,
      [employeeId, maxAttempts, durationMinutes],
    );
    const row = result.rows[0];
    if (!row) {
      // Unknown user: nothing to lock; report a state that never locks.
      return { failedLoginAttempts: 0, lockedUntil: null };
    }
    return {
      failedLoginAttempts: row['failed_login_attempts'] as number,
      lockedUntil: row['locked_until'] ? new Date(row['locked_until'] as string) : null,
    };
  }

  async resetLockout(employeeId: string): Promise<void> {
    await this.pool.query(
      `UPDATE users
       SET failed_login_attempts = 0, locked_until = NULL
       WHERE employee_id = $1;`,
      [employeeId],
    );
  }
}
