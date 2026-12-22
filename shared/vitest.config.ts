import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      // Active only under `vitest run --coverage`, so the plain test run pays nothing for it.
      provider: 'v8',
      reporter: ['lcov', 'text-summary'],
      reportsDirectory: './coverage',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts'],
    },
  },
});
