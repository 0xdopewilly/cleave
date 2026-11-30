// SPDX-License-Identifier: Apache-2.0
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import wasm from 'vite-plugin-wasm';
import { FILE_BUCKET, FILE_MAX_BUCKETS, FILE_OVERHEAD, isRefHex, validBlobLength } from '../src/file-format';

const here = path.dirname(fileURLToPath(import.meta.url));
const nm = (p: string) => path.resolve(here, 'node_modules', p);

// Live mode proves with the wallet, and FetchZkConfigProvider downloads the
// circuit keys from <origin>/zk/<tag>/{keys,zkir,compiler}/. <tag> is a hash of
// the files themselves, so a browser can never mix keys from two builds (a v1
// admit.bzkir cached for a day once made a v2 join fail its proof check), and a
// file never changes under its URL. vercel.json still has browsers revalidate them
// (a 304, not a second download) rather than keep them a year: a header rule can't
// tell a 200 from a 404, and a deploy missing a file would otherwise leave its 404
// cached for a year under the same tag. In dev they are served from the compiler output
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

// The file host in dev: the same contract as api/file.ts (the Vercel function), kept in
// memory and gone when the server stops. POST raw sealed bytes -> 201 { ref }, where ref is
// the first 16 bytes of SHA-256(body) computed here; GET ?ref=<32 hex> -> the bytes or 404.
// 400 for a bad ref or a body that isn't a sealed file's size, 413 over the largest one.
// No upload rate limit here: it is a per-instance brake in production only.
const FILE_MAX_BODY = FILE_OVERHEAD + FILE_BUCKET * FILE_MAX_BUCKETS;

function fileHostDev(): Plugin {
  const blobs = new Map<string, Buffer>();
  return {
    name: 'cleave-file-host-dev',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/file', (req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://dev.local');
        if (url.pathname !== '/') return next();
        const json = (body: unknown, status: number) => {
          res.statusCode = status;
          res.setHeader('content-type', 'application/json');
          res.setHeader('cache-control', 'no-store');
          res.end(JSON.stringify(body));
        };
        if (req.method === 'POST') {
          const declared = Number(req.headers['content-length']);
          if (Number.isFinite(declared) && declared > FILE_MAX_BODY) return json({ error: 'too large' }, 413);
          const chunks: Buffer[] = [];
          let size = 0;
          req.on('data', (c: Buffer) => {
            size += c.length;
            if (size <= FILE_MAX_BODY) chunks.push(c);
          });
          req.on('error', () => json({ error: 'bad request' }, 400));
          req.on('end', () => {
            if (size > FILE_MAX_BODY) return json({ error: 'too large' }, 413);
            const body = Buffer.concat(chunks);
            if (!validBlobLength(body.length)) return json({ error: 'not a sealed file' }, 400);
            const ref = crypto.createHash('sha256').update(body).digest('hex').slice(0, 32);
            blobs.set(ref, body);
            json({ ref }, 201);
          });
          return;
        }
        if (req.method === 'GET' || req.method === 'HEAD') {
          const ref = url.searchParams.get('ref') ?? '';
          if (!isRefHex(ref)) return json({ error: 'bad ref' }, 400);
          const found = blobs.get(ref);
          if (!found) return json({ error: 'not found' }, 404);
          res.statusCode = 200;
          res.setHeader('content-type', 'application/octet-stream');
          res.setHeader('content-length', String(found.length));
          res.setHeader('content-disposition', 'attachment');
          res.setHeader('x-content-type-options', 'nosniff');
          res.setHeader('cache-control', 'private, max-age=31536000, immutable');
          res.end(req.method === 'HEAD' ? undefined : found);
          return;
        }
        res.statusCode = 405;
        res.setHeader('allow', 'GET, POST');
        res.end();
      });
    },
  };
}

// Every page sets its first screen in the three latin variable fonts. Discovered only from the CSS, they arrive after
// the first render and the text reflows when they swap in (a 0.25 layout shift on /app). Preloading them from the HTML
// starts the download with the page. The hrefs are the emitted, hashed names, so the preload is the request the CSS uses.
const PRELOAD_FONTS = /^assets\/(funnel-display|funnel-sans|geist-mono)-latin-wght-normal-[\w-]+\.woff2$/;

function preloadFonts(): Plugin {
  return {
    name: 'cleave-preload-fonts',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const files = Object.keys(ctx.bundle ?? {}).filter((f) => PRELOAD_FONTS.test(f));
        return files.sort().map((f) => ({
          tag: 'link',
          attrs: { rel: 'preload', href: `/${f}`, as: 'font', type: 'font/woff2', crossorigin: '' },
          injectTo: 'head' as const,
        }));
      },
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
      // ../src/chat.ts and ../src/relay.ts sign and hash with these.
      '@noble/curves': nm('@noble/curves'),
      '@noble/hashes': nm('@noble/hashes'),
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
  plugins: [react(), wasm(), zkAssets(), fileHostDev(), preloadFonts()],
  optimizeDeps: {
    esbuildOptions: { target: 'esnext' },
    exclude: ['@midnightntwrk/ledger-v9', '@midnightntwrk/onchain-runtime-v4', '@midnight-ntwrk/midnight-js-protocol'],
  },
  server: { port: 5173, host: true, fs: { allow: [path.resolve(here, '..')] } },
});
