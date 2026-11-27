// The file host: a dumb, content-addressed drop for sealed attachments (see src/file.ts).
//
//   POST raw bytes      → stored once at f/<ref>, ref = first 16 bytes of SHA-256(body), returns { ref }
//   GET  ?ref=<32 hex>  → the bytes, or 404
//
// It never sees a key, a file name or a member key: only ciphertext whose length
// is a whole number of 128 KiB steps. It computes the ref itself, so nothing can
// be stored under someone else's ref, and the first upload of a ref is final.
// What it does see: each upload's and download's time and IP address. Next to the
// public leaveNote transaction a moment later, that can tie two addresses to one
// match (THREAT-MODEL.md, Attachments). Blobs expire after 90 days.
//
// Abuse brakes: browsers on other sites can't upload (the content type forces a
// CORS preflight this endpoint never answers, and Sec-Fetch-Site is checked),
// uploads and downloads are limited per address (IPv6 per /64) and per instance,
// and the CDN caches each ref, which never changes.
//
// The size rule mirrors src/file-format.ts; src/test/file.test.ts checks they agree.
// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { get, put } from '@vercel/blob';

const FILE_BUCKET = 128 * 1024;
const FILE_OVERHEAD = 12 + 16;
const FILE_MAX_BUCKETS = 17;
const MAX_BODY = FILE_OVERHEAD + FILE_BUCKET * FILE_MAX_BUCKETS;
const TTL_DAYS = 90;
const REF = /^[0-9a-f]{32}$/;

const WINDOW_MS = 10 * 60_000;
/** Per address per window. */
const UPLOADS = 12;
const DOWNLOADS = 120;
/** Per instance per hour: about 120 of the largest files. */
const UPLOAD_BYTES_PER_HOUR = 256 * 1024 * 1024;

const hits = new Map<string, number[]>();
let budget = { since: 0, bytes: 0 };

/** The client's address, with IPv6 cut to its /64 (one household or server gets one budget, not 2^64). */
function clientKey(req: Request): string {
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0]?.trim() || 'unknown';
  return ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip;
}

/** Counts this request against `key`; true when it is over `max` in the window. Expired entries are pruned, never all cleared. */
function limited(key: string, max: number): boolean {
  const now = Date.now();
  if (hits.size > 20_000) for (const [k, ts] of hits) if (now - (ts[ts.length - 1] ?? 0) >= WINDOW_MS) hits.delete(k);
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  const over = recent.length >= max;
  if (!over) recent.push(now);
  hits.set(key, recent);
  return over;
}

/** Only same-origin browser requests, or non-browser clients (which send no Sec-Fetch-Site). */
const crossSite = (req: Request): boolean => {
  const site = req.headers.get('sec-fetch-site');
  return site !== null && site !== 'same-origin';
};

const validLength = (n: number): boolean => {
  const body = n - FILE_OVERHEAD;
  return body > 0 && body % FILE_BUCKET === 0 && body / FILE_BUCKET <= FILE_MAX_BUCKETS;
};

const json = (body: unknown, status: number): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export async function POST(req: Request): Promise<Response> {
  if (crossSite(req)) return json({ error: 'same-origin only' }, 403);
  // Not a CORS-safelisted type, so a cross-site fetch needs a preflight, which gets no CORS answer.
  if (req.headers.get('content-type') !== 'application/octet-stream') return json({ error: 'send application/octet-stream' }, 415);
  const declared = Number(req.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BODY) return json({ error: 'too large' }, 413);
  if (limited(`up:${clientKey(req)}`, UPLOADS)) return json({ error: 'too many uploads, try again later' }, 429);
  const now = Date.now();
  if (now - budget.since > 3_600_000) budget = { since: now, bytes: 0 };
  if (budget.bytes + MAX_BODY > UPLOAD_BYTES_PER_HOUR) return json({ error: 'the file host is busy, try again later' }, 429);
  const body = new Uint8Array(await req.arrayBuffer());
  if (body.length > MAX_BODY) return json({ error: 'too large' }, 413);
  if (!validLength(body.length)) return json({ error: 'not a sealed file' }, 400);
  budget.bytes += body.length;
  const ref = createHash('sha256').update(body).digest('hex').slice(0, 32);
  try {
    await put(`f/${ref}`, Buffer.from(body), {
      access: 'private',
      addRandomSuffix: false,
      // Write-once. The path is the bytes' hash, so an existing blob already holds these bytes.
      allowOverwrite: false,
      contentType: 'application/octet-stream',
      ttlDays: TTL_DAYS,
    });
  } catch (e) {
    if (!/already exists/i.test((e as Error)?.message ?? '')) throw e;
  }
  return json({ ref }, 201);
}

export async function GET(req: Request): Promise<Response> {
  if (crossSite(req)) return json({ error: 'same-origin only' }, 403);
  const ref = new URL(req.url).searchParams.get('ref') ?? '';
  if (!REF.test(ref)) return json({ error: 'bad ref' }, 400);
  if (limited(`down:${clientKey(req)}`, DOWNLOADS)) return json({ error: 'too many downloads, try again later' }, 429);
  const found = await get(`f/${ref}`, { access: 'private' });
  if (!found || found.statusCode !== 200) return json({ error: 'not found' }, 404);
  // Read it whole (2.2 MB at most) and check it is what the ref names before serving it. The CDN keeps a
  // 200 for a year, so only a blob of a valid length that hashes to its ref may ever be one. (Never trust
  // found.blob.size for the length: for private blobs it can read 0, which empties the response.)
  const bytes = new Uint8Array(await new Response(found.stream).arrayBuffer());
  if (!validLength(bytes.length) || createHash('sha256').update(bytes).digest('hex').slice(0, 32) !== ref)
    return json({ error: 'the stored file is damaged' }, 502);
  return new Response(bytes, {
    headers: {
      'content-type': 'application/octet-stream',
      'content-length': String(bytes.length),
      'content-disposition': 'attachment',
      'x-content-type-options': 'nosniff',
      // The path is the content's hash, so it never changes: browsers keep it, and Vercel's CDN
      // answers repeats without running this function or reading the store again.
      'cache-control': 'private, max-age=31536000, immutable',
      'cdn-cache-control': 'public, max-age=31536000, immutable',
    },
  });
}
