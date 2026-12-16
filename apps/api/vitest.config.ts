import { defineConfig } from 'vitest/config';

// Global config of this unit (vitest ^2.1.0, monorepo root pin). The named
// test projects (`unit`, `integration`) live in `vitest.projects.ts` — vitest
// 2.1 discovers them there and selects them with --project in the
// `test:unit` / `test:integration` scripts.
export default defineConfig({
  test: {
    // Testcontainers integration tests start a container and apply all
    // migrations inside a beforeAll hook; a cold image cache can exceed the
    // 10 s default budget.
    hookTimeout: 120_000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['src/**/*.ts', 'migrations/**/*.ts'],
      thresholds: {
        // 80% line coverage floor — team rule, measured on the full assembled
        // suite by Build and Test. Kept configured from Step 2 onward; never
        // lowered to make a step pass.
        lines: 80,
      },
    },
  },
});
