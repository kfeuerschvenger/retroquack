import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // A room test is several network round trips, and the room files run in parallel on one machine.
    testTimeout: 20_000,
    setupFiles: ['./src/testSetup.ts'],
  },
});
