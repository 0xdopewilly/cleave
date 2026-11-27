// Try to cheat: the classic attacks on Cleave, as cards. This file is only the words and what each attack should
// meet, so the page can show it on Live without loading the contract. cheat-run.ts plays each attack against the
// compiled contract, and src/test/cheat.sim.test.ts checks that what it meets is what this file says, and that each
// assert message sits at the line of contract/cleave.compact cited here.
// SPDX-License-Identifier: Apache-2.0
import type { CircuitName } from './types';

export type AttackId = 'forge-match' | 'seal-twice' | 'ninth-half' | 'who-sealed' | 'read-note' | 'second-note' | 'stamp-other' | 'helper-key';

/**
 * How an attack ended. refused: a circuit's assert stopped it, so there was no transaction. unreadable: decryption
 * failed on the attacker's device. blind: the attacker learned a count and nothing more. works: the attack does what
 * it set out to do (a known limit). went-through: something that should have been refused was not, which is a bug.
 */
export type Outcome = 'refused' | 'unreadable' | 'blind' | 'works' | 'went-through';

/** What one step did. landed and refused are transactions; found, nothing and failed happen on the attacker's device. */
export type StepResult = 'landed' | 'refused' | 'found' | 'nothing' | 'failed';

export interface CheatStep {
  /** The circuit that ran, or null for work done on the attacker's device. */
  circuit: CircuitName | null;
  /** Who acted, as a handle. */
  who: string;
  label: string;
  result: StepResult;
  /** The exact error for a refusal or a failure; otherwise what came of it. */
  detail: string;
  /** For a refusal: whether every public value was the same after the call as before it. */
  unchanged?: boolean;
}

export interface CheatResult {
  id: AttackId;
  outcome: Outcome;
  /** The circuit of the step that decided it, or null when it was decided off-chain. */
  circuit: CircuitName | null;
  /** The exact error the deciding step threw (for a refusal, the runtime's "failed assert: …"), or what was found. */
  message: string;
  /** For a refusal: whether the ledger was untouched by the refused call. */
  unchanged?: boolean;
  steps: CheatStep[];
  /** Wall time for the whole run, room included, in ms. */
  ms: number;
}

export interface Attack {
  id: AttackId;
  title: string;
  /** What the attacker tries, in one sentence. */
  tries: string;
  /** Why it fails (or, for a limit, why it works), in a line. */
  why: string;
  /** What it should meet. For a refusal, the assert's own message, without the runtime's "failed assert: " prefix. */
  expect: { outcome: Outcome; circuit: CircuitName | null; assert?: string };
  /** Where the check lives. */
  source: { label: string; path: string; line?: number; href: string };
  /** Set for an attack that works by design: what to say about it. */
  limit?: string;
}

const REPO = 'https://github.com/0xdopewilly/cleave';
const at = (path: string, line: number, label = `${path.split('/').pop()}:${line}`) => ({ label, path, line, href: `${REPO}/blob/main/${path}#L${line}` });
export const THREATS_L1 = `${REPO}/blob/main/THREAT-MODEL.md#l1-a-second-key-or-a-helper-can-test-a-seal`;

/** The runtime's prefix for a failed assert, as compact-runtime throws it. */
export const ASSERT_PREFIX = 'failed assert: ';

export const ATTACKS: readonly Attack[] = [
  {
    id: 'forge-match',
    title: 'Forge a one-sided match',
    tries: 'Mallory seals for Bob, slips the v1 forged answer into her own seal, then records a match Bob never agreed to.',
    why: 'Since v2 an answer hashes the envelope it answers, so the forged points answer nothing. Only Bob’s key answers Mallory’s envelope, and only by sealing back.',
    expect: { outcome: 'refused', circuit: 'confirm', assert: 'Not mutual (yet)' },
    source: at('contract/cleave.compact', 311),
  },
  {
    id: 'seal-twice',
    title: 'Seal twice for the same person',
    tries: 'Mallory seals for Bob, then seals again on a fresh slot with a fresh one-time key, to look like two admirers.',
    why: 'The first seal spent a pair nullifier, H(4, sk, target). A new slot or a new one-time key doesn’t change it.',
    expect: { outcome: 'refused', circuit: 'signal', assert: 'You already sealed for them' },
    source: at('contract/cleave.compact', 277),
  },
  {
    id: 'ninth-half',
    title: 'Seal a ninth half',
    tries: 'Mallory uses all 8 seals, then skips the app’s check and asks the contract for a ninth, or reuses a slot.',
    why: 'The circuit only takes slots 1 to 8, and each slot spends its own nullifier, H(3, sk, slot), once.',
    expect: { outcome: 'refused', circuit: 'signal', assert: 'No seals left' },
    source: at('contract/cleave.compact', 269),
  },
  {
    id: 'who-sealed',
    title: 'Find out who sealed for you',
    tries: 'Two members sealed for you. Work out which two from the chain alone, with your own key and everyone’s public key.',
    why: 'A seal posts a one-time envelope and nullifiers keyed by the sender’s secret. Nothing on chain names the sender, so you get a count.',
    expect: { outcome: 'blind', circuit: null },
    source: at('contract/cleave.compact', 286),
  },
  {
    id: 'read-note',
    title: 'Read another pair’s note',
    tries: 'Alice and Bob matched and Alice left a note. Mallory copies its ciphertext off the public ledger and tries to open it.',
    why: 'The note key is derived from the pair’s shared point, skA·pkB, which only Alice and Bob can compute.',
    expect: { outcome: 'unreadable', circuit: null },
    source: at('src/note.ts', 171),
  },
  {
    id: 'second-note',
    title: 'Leave a second note',
    tries: 'Alice already left Bob her one note. She sends another, to replace it or to keep talking on chain.',
    why: 'A note lives at H(6, s, author): one place per author per pair, and the circuit never writes over it.',
    expect: { outcome: 'refused', circuit: 'leaveNote', assert: 'Note already left' },
    source: at('contract/cleave.compact', 325),
  },
  {
    id: 'stamp-other',
    title: 'Stamp a file for someone else’s match',
    tries: 'Mallory stamps a file for Alice and Bob’s match. Then Bob tries to make a stamp that reads as Alice’s.',
    why: 'A stamp’s place is H(8, s, author, file), and both s and the author come from the caller’s own secret key.',
    expect: { outcome: 'refused', circuit: 'stamp', assert: 'Not a match' },
    source: at('contract/cleave.compact', 337),
  },
  {
    id: 'helper-key',
    title: 'Test a seal with a helper key',
    tries: 'You hold a second key, or know someone who sealed for Alice. Together you check whether Alice sealed for you, without sealing back.',
    why: 'Alice’s client answers every envelope in her inbox, in each channel she sealed in. Whoever wrote one of those envelopes can work out her answer and look for it.',
    expect: { outcome: 'works', circuit: null },
    source: { label: 'THREAT-MODEL.md, L1', path: 'THREAT-MODEL.md', href: THREATS_L1 },
    limit: 'Known limit, not a defense. One verified key per person narrows it. It still can’t record a match.',
  },
];

export const attackById = (id: AttackId): Attack => {
  const a = ATTACKS.find((x) => x.id === id);
  if (!a) throw new Error(`No attack ${id}`);
  return a;
};
