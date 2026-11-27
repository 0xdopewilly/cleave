// SPDX-License-Identifier: Apache-2.0
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import wasm from 'vite-plugin-wasm';

const here = path.dirname(fileURLToPath(import.meta.url));
const nm = (p: string) => path.resolve(here, 'node_modules', p);

// Live mode proves with the wallet, and FetchZkConfigProvider downloads the
// circuit keys from <origin>/zk/<tag>/{keys,zkir,compiler}/. <tag> is a hash of
// the files themselves, so a browser can never mix keys from two builds (a v1
// admit.bzkir cached for a day once made a v2 join fail its proof check), and the
// files can be cached forever. In dev they are served from the compiler output
// (../contract/managed/cleave); in a build they are copied into dist/zk/<tag>.
// The landing page never requests them.
const ZK_SRC = path.resolve(here, '../contract/managed/cleave');
const ZK_DIRS = ['keys', 'zkir', 'compiler'];

function zkTag(): string {
  const h = crypto.createHash('sha256');
  for (const d of ZK_DIRS) {
    const dir = path.join(ZK_SRC, d);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).sort()) {
      h.update(`${d}/${f}\0`);
      h.update(fs.readFileSync(path.join(dir, f)));
    }
  }
  return h.digest('hex').slice(0, 12);
}
const ZK_TAG = zkTag();

function zkAssets(): Plugin {
  return {
    name: 'cleave-zk-assets',
    configureServer(server) {
      server.middlewares.use('/zk', (req, res) => {
        const rel = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/').replace(`/${ZK_TAG}/`, '/');
        const file = path.resolve(ZK_SRC, '.' + rel);
        const ok = file.startsWith(ZK_SRC + path.sep) && ZK_DIRS.includes(path.relative(ZK_SRC, file).split(path.sep)[0] ?? '') && fs.existsSync(file) && fs.statSync(file).isFile();
        if (!ok) {
          res.statusCode = 404;
          res.end('not found');
          return;
        }
        res.setHeader('content-type', file.endsWith('.json') ? 'application/json' : 'application/octet-stream');
        res.setHeader('cache-control', 'no-cache');
        fs.createReadStream(file).pipe(res);
      });
    },
    writeBundle(opts) {
      const out = path.resolve(opts.dir ?? path.resolve(here, 'dist'), 'zk', ZK_TAG);
      for (const d of ZK_DIRS) if (fs.existsSync(path.join(ZK_SRC, d))) fs.cpSync(path.join(ZK_SRC, d), path.join(out, d), { recursive: true });
    },
  };
}

export default defineConfig({
  define: { __ZK_TAG__: JSON.stringify(ZK_TAG) },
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
