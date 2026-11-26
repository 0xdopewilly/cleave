// SPDX-License-Identifier: Apache-2.0
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import wasm from 'vite-plugin-wasm';
import topLevelAwait from 'vite-plugin-top-level-await';

const here = path.dirname(fileURLToPath(import.meta.url));
const nm = (p: string) => path.resolve(here, 'node_modules', p);

export default defineConfig({
  resolve: {
    // The contract bindings and SDK live one level up (../contract, ../src) and
    // import the runtime by bare name. Resolve those names to this package.
    alias: {
      '@midnight-ntwrk/compact-runtime': nm('@midnight-ntwrk/compact-runtime'),
      '@midnightntwrk/onchain-runtime-v4': nm('@midnightntwrk/onchain-runtime-v4'),
    },
  },
  build: {
    target: 'esnext',
    cssCodeSplit: true,
    commonjsOptions: { transformMixedEsModules: true },
    rollupOptions: {
      output: {
        // The landing page ships only React, Motion and fonts. Everything that
        // talks to Midnight is split into chunks loaded when /app opens.
        manualChunks(id) {
          if (id.includes('node_modules/motion') || id.includes('node_modules/framer-motion')) return 'motion';
          if (id.includes('node_modules/react')) return 'react';
          return undefined;
        },
      },
    },
  },
  plugins: [react(), wasm(), topLevelAwait()],
  optimizeDeps: {
    esbuildOptions: { target: 'esnext' },
    exclude: ['@midnightntwrk/ledger-v9', '@midnightntwrk/onchain-runtime-v4', '@midnight-ntwrk/midnight-js-protocol'],
  },
  server: { port: 5173, host: true, fs: { allow: [path.resolve(here, '..')] } },
});
