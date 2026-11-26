// Mutual: the compiled contract and its witnesses.
// SPDX-License-Identifier: Apache-2.0
//
// The imports resolve against contract/managed/mutual, which `npm run compile`
// (or `compile:fast`) generates. That folder is gitignored.
export {
  Contract,
  ledger,
  pureCircuits,
  type Witnesses,
  type Ledger,
  type ImpureCircuits,
  type PureCircuits,
} from './managed/mutual/contract/index.js';
export { witnesses, emptyPrivateState, type MutualPrivateState, type OutgoingSignal } from './witnesses.js';
