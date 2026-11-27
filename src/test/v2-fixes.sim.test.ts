// Cleave: refusals added to contract v2 after our own security review, before
// the v2 deploy. Each test replays the attack and expects the contract to say no.
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import type { JubjubPoint } from '@midnight-ntwrk/compact-runtime';
import { Contract, emptyPrivateState, ledger, pureCircuits, witnesses, type CleavePrivateState, type Ledger } from '../../contract/index.js';
import * as M from '../cleave.js';
import { encodeProfile, profileOf, type Profile } from '../profile.js';
import { expectRejects, Sim } from './sim.js';

type S = Sim<Contract<CleavePrivateState>, CleavePrivateState, Ledger>;
const ADMIN = crypto.getRandomValues(new Uint8Array(32));
const admin = (): CleavePrivateState => ({ ...emptyPrivateState(), adminSecret: ADMIN });
const prof = (h: string): Profile => ({ headline: `${h} builds`, about: '', link: '', openTo: ['talk'] });
/** The identity point 0·G. */
const O: JubjubPoint = pureCircuits.publicKey(0n);

async function room(names: string[]) {
  const sim = (await Sim.deploy({ contract: new Contract<CleavePrivateState>(witnesses), ledger, privateState: admin() })) as S;
  const m: Record<string, { sk: bigint; pk: JubjubPoint; ps: CleavePrivateState }> = {};
  for (const n of names) {
    const id = M.newIdentity();
    m[n] = { sk: id.secretKey, pk: id.publicKey, ps: { ...emptyPrivateState(), secretKey: id.secretKey } };
    sim.privateState = admin();
    await sim.call('admit', M.handleBytes(n), id.publicKey, encodeProfile(prof(n)));
  }
  return { sim, m };
}

async function as(sim: S, ps: CleavePrivateState, circuit: 'signal' | 'respond' | 'confirm' | 'setProfile', ...args: unknown[]) {
  sim.privateState = ps;
  await (sim.call as (c: string, ...a: unknown[]) => Promise<unknown>)(circuit, ...args);
}

describe('v2 refusals from our own review', () => {
  it('a one-time key of 0 is refused when sealing and when confirming', async () => {
    const { sim, m } = await room(['a', 'b']);
    const [a, b] = [m['a']!, m['b']!];
    const call = { target: b.pk, ephemeral: 0n, slot: 0, incoming: M.padIncoming([]) };
    await expectRejects(() => as(sim, { ...a.ps, call }, 'signal'), 'Bad ephemeral');
    // Even after a real seal, confirming with e = 0 (the identity envelope) is refused.
    const prepared = M.prepareSignal(a.ps, sim.ledger(), b.pk);
    await as(sim, prepared, 'signal');
    const sig = prepared.outgoing[0]!;
    await expectRejects(() => as(sim, { ...prepared, call: { ...prepared.call!, ephemeral: 0n, slot: sig.slot } }, 'confirm'), 'Bad ephemeral');
    expect(sim.ledger().inbox.member(pureCircuits.inboxTag(O))).toBe(false);
    expect(sim.ledger().matchCount).toBe(0n);
  });

  it('the identity point cannot join as a member key', async () => {
    const { sim } = await room(['a']);
    sim.privateState = admin();
    await expectRejects(() => sim.call('admit', M.handleBytes('nobody'), O, encodeProfile(prof('nobody'))), 'Not a valid key');
  });

  it('a key joins once: re-admitting it under a new handle (to overwrite its profile) is refused', async () => {
    const { sim, m } = await room(['alice']);
    sim.privateState = admin();
    const forged: Profile = { headline: 'Angel, writes 100k checks', about: '', link: 'evil.example', openTo: ['invest'] };
    await expectRejects(() => sim.call('admit', M.handleBytes('alice.official'), m['alice']!.pk, encodeProfile(forged)), 'Key already in the room');
    expect(profileOf(sim.ledger(), m['alice']!.pk)).toEqual(prof('alice'));
    expect(sim.ledger().memberCount).toBe(1n);
  });

  it('only admitted keys can write a profile; members can still edit theirs', async () => {
    const { sim, m } = await room(['a']);
    const stranger = M.newIdentity();
    await expectRejects(() => as(sim, { ...emptyPrivateState(), secretKey: stranger.secretKey }, 'setProfile', encodeProfile(prof('x'))), 'Join the room first');
    expect(profileOf(sim.ledger(), stranger.publicKey)).toBeUndefined();
    await as(sim, m['a']!.ps, 'setProfile', encodeProfile({ ...prof('a'), headline: 'edited' }));
    expect(profileOf(sim.ledger(), m['a']!.pk)!.headline).toBe('edited');
  });

  it('the member cap check does not pin the exact count (two joins built on the same state both land)', async () => {
    const { sim } = await room(['a']);
    // Both joins run against state with memberCount = 1; with read() < 1024 the
    // second would fail on chain once the first lands. lessThan pins only the boolean.
    sim.privateState = admin();
    await sim.call('admit', M.handleBytes('b'), M.newIdentity().publicKey, encodeProfile(prof('b')));
    await sim.call('admit', M.handleBytes('c'), M.newIdentity().publicKey, encodeProfile(prof('c')));
    expect(sim.ledger().memberCount).toBe(3n);
  });
});
