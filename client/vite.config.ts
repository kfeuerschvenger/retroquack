import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { retroquackAssets } from './build/assets.ts';

export default defineConfig({
  plugins: [react(), tailwindcss(), retroquackAssets()],
  build: {
    // Phaser is one large vendor file that only changes on an upgrade. The limit sits above it and still flags anything else that grows.
    chunkSizeWarningLimit: 1600,
    rolldownOptions: {
      output: { codeSplitting: { groups: [{ name: 'phaser', test: /node_modules[\\/]phaser[\\/]/ }] } },
    },
  },
  // Images are sent to the server and read from it with relative addresses, so that they work the same behind the proxy in production and here.
  server: { proxy: { '/images': 'http://localhost:2567' } },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/testSetup.ts'],
    testTimeout: 15_000,
    coverage: {
      // Active only under `vitest run --coverage`, so the plain test run pays nothing for it.
      provider: 'v8',
      reporter: ['lcov', 'text-summary'],
      reportsDirectory: './coverage',
      include: ['src/**/*.{ts,tsx}', 'build/**/*.ts'],
      exclude: ['src/**/*.test.{ts,tsx}', 'build/**/*.test.ts', 'src/testSetup.ts'],
    },
  },
});
