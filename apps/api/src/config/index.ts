import { parseConfig, type Config } from './schema.js';

export { parseConfig };
export type { Config };

/**
 * Loads and validates the application configuration from the process
 * environment. Throws (fail-fast) when any required variable is missing or
 * invalid — the process must never start with a partially valid config.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return parseConfig(env);
}
