// Is a Midnight wallet (Lace) in this browser? It reads window.midnight and nothing else: no Midnight.js, no WASM,
// so onboarding can ask before the Live engine loads, and phones never download the wallet code.
// SPDX-License-Identifier: Apache-2.0
import type { InitialAPI } from '@midnight-ntwrk/dapp-connector-api';

/** The DApp connector API major version this app speaks. */
const API_MAJOR = /^4\./;

/** The injected wallet to use: Lace if it is there, otherwise the first wallet that speaks connector API 4.x. */
export function findWallet(): InitialAPI | undefined {
  const all = (globalThis as unknown as { midnight?: Record<string, unknown> }).midnight;
  if (!all || typeof all !== 'object') return undefined;
  const wallets = Object.values(all).filter(
    (w): w is InitialAPI => !!w && typeof w === 'object' && 'apiVersion' in w && API_MAJOR.test(String((w as InitialAPI).apiVersion)),
  );
  return wallets.find((w) => w.rdns === 'io.lace.wallet') ?? wallets[0];
}

/** Whether a Midnight wallet (connector API 4.x) is injected right now. Cheap and synchronous. */
export const detectWallet = (): boolean => !!findWallet();

/**
 * Resolves true as soon as a wallet is injected, or false after `ms`. Lace injects window.midnight a moment after
 * the page loads, so a check at first paint can miss it. Polls every 100 ms; no listeners are left behind.
 */
export function waitForWallet(ms = 1500): Promise<boolean> {
  if (detectWallet()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const start = Date.now();
    const tick = () => {
      if (detectWallet()) return resolve(true);
      if (Date.now() - start >= ms) return resolve(false);
      setTimeout(tick, 100);
    };
    setTimeout(tick, 100);
  });
}
