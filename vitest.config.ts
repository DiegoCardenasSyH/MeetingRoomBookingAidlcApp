import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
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
