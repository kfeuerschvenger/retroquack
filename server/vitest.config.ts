import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // A room test is several network round trips, and the room files run in parallel on one machine.
    testTimeout: 20_000,
    setupFiles: ['./src/testSetup.ts'],
    coverage: {
      // Active only under `vitest run --coverage`, so the plain test run pays nothing for it.
      provider: 'v8',
      reporter: ['lcov', 'text-summary'],
      reportsDirectory: './coverage',
      include: ['src/**/*.ts', 'tools/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'tools/**/*.test.ts', 'src/testSetup.ts'],
    },
  },
});
