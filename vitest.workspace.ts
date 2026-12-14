import { defineWorkspace } from 'vitest/config';

/**
 * Vitest workspace (vitest ^1 style): two projects scoped to this unit's test
 * directories.
 * - `unit` — no I/O: pure domain logic + Fastify inject tests.
 * - `integration` — Testcontainers PostgreSQL 16 (Docker required).
 */
export default defineWorkspace([
  {
    test: {
      name: 'unit',
      include: ['tests/unit/**/*.test.ts'],
      environment: 'node',
    },
  },
  {
    test: {
      name: 'integration',
      include: ['tests/integration/**/*.test.ts'],
      environment: 'node',
      // Integration tests start a PostgreSQL container per file; generous
      // timeouts and sequential files keep runs stable.
      testTimeout: 60_000,
      hookTimeout: 120_000,
      fileParallelism: false,
    },
  },
]);
