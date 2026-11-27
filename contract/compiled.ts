// Cleave's compiled contract with its witnesses and ZK assets, for Node scripts.
// It is kept apart from contract/index.ts because it imports node:url, and
// index.ts is also loaded in the browser. The pattern follows
// midnight-examples/examples/voting/contract/index.ts (Apache-2.0).
// SPDX-License-Identifier: Apache-2.0
import { fileURLToPath } from 'node:url';
import { CompiledContract } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-js';
import { Contract } from './managed/cleave/contract/index.js';
import { witnesses } from './witnesses.js';

/** contract/managed/cleave: compiler output with keys/ and zkir/. */
export const zkConfigPath = fileURLToPath(new URL('./managed/cleave', import.meta.url));

export const CompiledCleaveContract = CompiledContract.make('CleaveContract', Contract).pipe(
  CompiledContract.withWitnesses(witnesses),
  CompiledContract.withCompiledFileAssets(zkConfigPath),
);

export type CleaveCircuitId = 'admit' | 'signal' | 'respond' | 'confirm' | 'leaveNote' | 'setProfile' | 'stamp';
