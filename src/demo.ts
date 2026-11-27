// The demo directory on Preview: handles and their member keys.
// Keys are Jubjub secret scalars created on first use in .env.<network>
// (gitignored). They stand in for keys that, in real use, live only on each
// member's own device.
// SPDX-License-Identifier: Apache-2.0
import { ensureSecret } from './env.js';
import { randomScalar } from './cleave.js';

export const DEMO_HANDLES = ['alice', 'acme', 'bob', 'globex', 'carol'] as const;
export type DemoHandle = (typeof DEMO_HANDLES)[number];

export const memberKey = (handle: string): bigint =>
  BigInt(
    `0x${ensureSecret(
      `MUTUAL_MEMBER_${handle.toUpperCase()}_SK`,
      () => randomScalar().toString(16),
      `Mutual demo member ${handle} (Jubjub secret scalar)`,
    )}`,
  );
