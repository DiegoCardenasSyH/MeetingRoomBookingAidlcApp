import { defineConfig } from 'vitest/config';

// Unit test configuration for the SchedulingKernel library (u3-scheduling).
// Scoped strictly to this unit's sources: src/scheduling/**/*.test.ts.
// Coverage provider is v8; the project-wide 80% line floor is measured by
// Build and Test over the full assembled suite (never lowered here).
export default defineConfig({
  // Anchor paths (include/coverage) to the config's directory so the
  // documented run commands work from the AI-DLC workspace root as written.
  root: __dirname,
  test: {
    environment: 'node',
    include: ['src/scheduling/**/*.test.ts'],
    passWithNoTests: true,
    coverage: {
      provider: 'v8'
    }
  }
});
