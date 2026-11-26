// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import wasm from 'vite-plugin-wasm';

const here = path.dirname(fileURLToPath(import.meta.url));
const nm = (p: string) => path.resolve(here, 'node_modules', p);

// Live mode proves with the wallet, and FetchZkConfigProvider downloads the
// circuit keys from <origin>/zk/{keys,zkir,compiler}/. In dev those are served
// from the compiler output (../contract/managed/mutual); in a build they are
// copied into dist/zk. The landing page never requests them.
function zkAssets(): Plugin {
  const src = path.resolve(here, '../contract/managed/mutual');
  const dirs = ['keys', 'zkir', 'compiler'];
  return {
    name: 'mutual-zk-assets',
    configureServer(server) {
      server.middlewares.use('/zk', (req, res) => {
        const rel = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/');
        const file = path.resolve(src, '.' + rel);
        const ok = file.startsWith(src + path.sep) && dirs.includes(path.relative(src, file).split(path.sep)[0] ?? '') && fs.existsSync(file) && fs.statSync(file).isFile();
        if (!ok) {
          res.statusCode = 404;
          res.end('not found');
          return;
        }
        res.setHeader('content-type', file.endsWith('.json') ? 'application/json' : 'application/octet-stream');
        res.setHeader('cache-control', 'public, max-age=3600');
        fs.createReadStream(file).pipe(res);
      });
    },
    writeBundle(opts) {
      const out = path.resolve(opts.dir ?? path.resolve(here, 'dist'), 'zk');
      for (const d of dirs) if (fs.existsSync(path.join(src, d))) fs.cpSync(path.join(src, d), path.join(out, d), { recursive: true });
    },
  };
}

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
  plugins: [react(), wasm(), zkAssets()],
  optimizeDeps: {
    esbuildOptions: { target: 'esnext' },
    exclude: ['@midnightntwrk/ledger-v9', '@midnightntwrk/onchain-runtime-v4', '@midnight-ntwrk/midnight-js-protocol'],
  },
  server: { port: 5173, host: true, fs: { allow: [path.resolve(here, '..')] } },
});
