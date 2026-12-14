import { randomBytes } from 'node:crypto';

/**
 * Generates a cryptographically random 256-bit secret encoded as base64
 * (44 characters). Used to produce values for the `JWT_SECRETS` environment
 * variable — secrets are generated offline and injected at deploy time; this
 * helper is a developer convenience only and is never called at runtime.
 */
export function generateJwtSecret(): string {
  return randomBytes(32).toString('base64');
}
