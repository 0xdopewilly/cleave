// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import wasm from 'vite-plugin-wasm';
import topLevelAwait from 'vite-plugin-top-level-await';

export default defineConfig({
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
  server: { port: 5173, host: true },
});
