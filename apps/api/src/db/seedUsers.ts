import 'dotenv/config';
import { hash } from '@node-rs/bcrypt';
import { createLogger } from '../adapters/observability/logger.js';
import { createPool } from '../adapters/db/pool.js';
import { loadConfig } from '../config/index.js';

/**
 * Demo seed: creates the development users (one admin, one employee). There is
 * no registration endpoint, so the first accounts must come from the seed or a
 * manual insert. Passwords come from the environment (dev defaults below) and
 * are stored bcrypt-hashed with the configured cost (BR1.4). Idempotent —
 * re-running upserts the rows (password/role reset, lockout cleared) so the
 * demo credentials are always valid.
 */
interface SeedUser {
  employeeId: string;
  email: string;
  displayName: string;
  role: 'admin' | 'employee';
  passwordEnv: string;
  defaultPassword: string;
}

const SEED_USERS: SeedUser[] = [
  {
    employeeId: 'admin-001',
    email: 'admin@demo.local',
    displayName: 'Demo Admin',
    role: 'admin',
    passwordEnv: 'SEED_ADMIN_PASSWORD',
    defaultPassword: 'Admin1234!',
  },
  {
    employeeId: 'emp-001',
    email: 'empleado@demo.local',
    displayName: 'Demo Empleado',
    role: 'employee',
    passwordEnv: 'SEED_EMPLOYEE_PASSWORD',
    defaultPassword: 'Empleado1234!',
  },
];

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger(config);
  const pool = createPool(config, logger);

  try {
    for (const user of SEED_USERS) {
      const plaintext = process.env[user.passwordEnv] ?? user.defaultPassword;
      const passwordHash = await hash(plaintext, config.BCRYPT_COST);

      await pool.query(
        `
        INSERT INTO users (employee_id, email, display_name, role, password_hash)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (employee_id) DO UPDATE
          SET email = EXCLUDED.email,
              display_name = EXCLUDED.display_name,
              role = EXCLUDED.role,
              password_hash = EXCLUDED.password_hash,
              failed_login_attempts = 0,
              locked_until = NULL
        `,
        [user.employeeId, user.email, user.displayName, user.role, passwordHash],
      );
      logger.info({ employeeId: user.employeeId, role: user.role }, 'Demo user seeded');
    }

    logger.info('All demo users seeded');
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  // Fail loud: a seed that did not complete must abort the deploy.
  console.error(error);
  process.exit(1);
});
