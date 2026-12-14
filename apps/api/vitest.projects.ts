import { defineWorkspace } from 'vitest/config';

// Named test projects of this unit (vitest ^2.1.0): vitest 2.1 discovers
// projects through this file and selects them with --project, so the
// `test:unit` / `test:integration` scripts stay unit-scoped.
export default defineWorkspace([
  {
    test: {
      name: 'unit',
      include: ['tests/unit/**/*.test.ts'],
    },
  },
  {
    test: {
      name: 'integration',
      include: ['tests/integration/**/*.test.ts'],
    },
  },
  {
    test: {
      name: 'audit',
      include: ['test/audit/**/*.test.ts'],
    },
  },
]);
