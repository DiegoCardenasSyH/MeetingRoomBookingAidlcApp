import { z } from 'zod';

/**
 * Boolean-valued environment variable parsing. `z.coerce.boolean()` treats the
 * string `"false"` as `true`, so parse explicit string forms instead.
 */
const booleanEnv = z.enum(['true', 'false']).transform((value) => value === 'true');

/**
 * `JWT_SECRETS` is a comma-separated list of HS256 secrets (SD1.2).
 * `JWT_SECRETS[0]` signs; every entry is accepted for verification during the
 * rotation overlap window. Each secret must be at least 32 characters
 * (256 bits) and the list must not be empty — the process fails fast at
 * startup otherwise (RL2.2).
 */
const jwtSecrets = z
  .string()
  .transform((value) =>
    value
      .split(',')
      .map((secret) => secret.trim())
      .filter((secret) => secret.length > 0),
  )
  .refine((secrets) => secrets.length > 0, {
    message: 'JWT_SECRETS must contain at least one secret',
  })
  .refine((secrets) => secrets.every((secret) => secret.length >= 32), {
    message: 'every JWT_SECRETS entry must be at least 32 characters long',
  });

/**
 * Application configuration schema, validated with zod at startup (TS1.6).
 * All values come from environment variables — never from code or config
 * files committed to the repository (SR3.1).
 */
export const configSchema = z.object({
  // Server
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default('0.0.0.0'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),

  // Database (Q5: PostgreSQL 16)
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DB_POOL_SIZE: z.coerce.number().int().positive().default(10),
  DB_SSL: booleanEnv.default('true'),

  // JWT (BR1.1 HS256; SD1.2 secret rotation)
  JWT_SECRETS: jwtSecrets,
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900), // 15 min — BR1.2
  JWT_REFRESH_TTL_SECONDS: z.coerce.number().int().positive().default(604800), // 7 days — SR1.1
  JWT_ISSUER: z.string().min(1).default('meeting-room-booking'),
  JWT_AUDIENCE: z.string().min(1).default('meeting-room-booking-api'),

  // Password hashing (BR1.4)
  BCRYPT_COST: z.coerce.number().int().min(10).max(15).default(12),

  // Account lockout (SR4.1 / Q6)
  LOCKOUT_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  LOCKOUT_DURATION_MINUTES: z.coerce.number().int().positive().default(15),

  // Audit (U5 AuditUnit): table name of the immutable booking audit trail.
  // No audit-specific secret exists (Q5 of infrastructure design: env files
  // only); the module reads every other value from the shared config above.
  AUDIT_LOG_TABLE: z.string().min(1).default('audit_log'),

  // Observability
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),

  // Token validation cache (CD1.1): TTL 5 min, 1,000 entries max.
  TOKEN_VALIDATION_CACHE_TTL_SECONDS: z.coerce.number().int().positive().default(300),
  TOKEN_VALIDATION_CACHE_MAX_ENTRIES: z.coerce.number().int().positive().default(1000),
});

export type Config = z.infer<typeof configSchema>;

/**
 * Parses and validates configuration from a record of environment variables.
 * Throws a descriptive error listing every invalid or missing field so the
 * process fails fast at startup (TS1.6).
 */
export function parseConfig(env: NodeJS.ProcessEnv | Record<string, string | undefined>): Config {
  const result = configSchema.safeParse(env);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid configuration:\n${details}`);
  }
  return result.data;
}
