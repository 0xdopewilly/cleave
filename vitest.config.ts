import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // One id for the file host's storage client, so file.test.ts's mock applies however ui/ is installed.
  resolve: { alias: { '@vercel/blob': fileURLToPath(new URL('./src/test/stubs/vercel-blob.ts', import.meta.url)) } },
  test: {
    environment: 'node',
    globals: true,
    include: ['src/**/*.test.ts'],
    testTimeout: 120_000,
    sequence: { concurrent: false },
  },
});
