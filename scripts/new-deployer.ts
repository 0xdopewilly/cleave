// Creates the Preview deployer wallet and prints its unshielded address for the faucet.
// The seed is written to .env.preview (gitignored). It is the only copy, so never commit it.
// SPDX-License-Identifier: Apache-2.0

import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { WalletSeeds } from '@midnight-ntwrk/testkit-js';
import { createKeystore } from '@midnightntwrk/wallet-sdk/unshielded';

const envPath = '.env.preview';
if (existsSync(envPath) && !process.argv.includes('--force')) {
  throw new Error(`${envPath} already exists. It holds the only copy of the deployer seed; refusing to overwrite.`);
}

const seed = randomBytes(32).toString('hex');
const keystore = createKeystore({ kind: 'schnorr', secret: WalletSeeds.fromMasterSeed(seed).unshielded }, 'preview');
const address = String(keystore.getBech32Address());

writeFileSync(
  envPath,
  [
    `# Mutual Preview deployer, created ${new Date().toISOString()}. Secret and gitignored.`,
    `# ${address}`,
    `MIDNIGHT_PREVIEW_DEPLOYER_SEED=${seed}`,
    '',
  ].join('\n'),
  { mode: 0o600 },
);

console.log(`DEPLOYER_ADDRESS=${address}`);
console.log('Fund it at https://faucet.preview.midnight.network/');
