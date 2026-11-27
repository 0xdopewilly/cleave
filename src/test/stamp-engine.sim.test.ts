// Cleave: stamps as the app makes and reads them. The Sandbox engine (ui/src/app/engine/sandbox.ts) runs the
// compiled contract's stamp circuit in the simulator, the same path as every other Sandbox call. Checked here: who
// stamped a file for a pair, seen from each side; the feed row a stamp makes (a stamp, not a note); the refusals
// as sentences; the notes count; and the stamps the demo room is seeded with.
// SPDX-License-Identifier: Apache-2.0
import { beforeAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { toAttachment } from '../file.js';
import { noteCounts } from '../stamp.js';
import type { Ledger } from '../../contract/index.js';
import type { SandboxEngine } from '../../ui/src/app/engine/sandbox';

// The engine schedules with window.setTimeout: in Node the global object stands in for window.
(globalThis as { window?: unknown }).window ??= globalThis;

const enc = new TextEncoder();
const pdf = (name: string, body: string) => toAttachment(name, enc.encode(`%PDF-1.4\n${body}\n%%EOF\n`));
const offer = pdf('offer.pdf', 'Offer letter for the Compact engineer role.');
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const profile = { headline: 'Engineer', about: '', link: '', openTo: [] };

const until = async (cond: () => boolean | Promise<boolean>, ms = 15_000): Promise<void> => {
  const end = Date.now() + ms;
  while (!(await cond())) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 25));
  }
};

let e: SandboxEngine;
/** The newest stamp row in the feed. Cast members' timers add rows of their own meanwhile, so rows are found by circuit. */
const lastStamp = () => e.getView().feed.find((f) => f.circuit === 'stamp');
const stampRows = () => e.getView().feed.filter((f) => f.circuit === 'stamp').length;
/** The simulator's ledger, for counting the notes map. Private to the engine; read here only. */
const ledgerOf = (x: SandboxEngine) => (x as unknown as { sim: { ledger(): Ledger } }).sim.ledger();

beforeAll(async () => {
  const { SandboxEngine } = await import('../../ui/src/app/engine/sandbox');
  e = new SandboxEngine();
  await e.init();
  await e.join('tester', profile);
  // A match with alice, made by both seats in this tab: alice seals first, then the newcomer.
  e.actAs('alice');
  await e.seal('tester');
  e.actAs('tester');
  expect((await e.seal('alice')).mutualWith).toBe('alice');
}, 60_000);

describe('stamps in the Sandbox engine', () => {
  it('the room takes stamps', () => {
    expect(e.getView().stampLive).toBe(true);
  });

  it('nothing is stamped before anyone stamps', async () => {
    const s = await e.stampStatus('alice', offer);
    expect(s.digestHex).toBe(sha(offer.bytes));
    expect(s.mine).toBeUndefined();
    expect(s.theirs).toBeUndefined();
  });

  it('a stamp is a feed row of its own, marked as ours, and the notes count does not move', async () => {
    const before = noteCounts(ledgerOf(e));
    const block = e.getView().block;
    const stages: string[] = [];
    const s = await e.stampFile('alice', offer, (x) => stages.push(x));
    expect(stages).toEqual(['prove', 'submit', 'filed']);
    expect(s.mine?.block).toBeGreaterThan(block);
    expect(s.mine?.at).toBeTypeOf('number');
    expect(s.theirs).toBeUndefined();

    const after = noteCounts(ledgerOf(e));
    expect(after).toEqual({ notes: before.notes, stamps: before.stamps + 1 });

    const row = lastStamp()!;
    expect(row.mine).toBe(true);
    expect(row.block).toBe(s.mine?.block);
    expect(row.bits.map((b) => b.label)).toEqual(['stamp index', 'stamp marker (fixed)']);
  });

  it('the other member sees it as theirs, and nobody else can check it', async () => {
    e.actAs('alice');
    try {
      const s = await e.stampStatus('tester', offer);
      expect(s.theirs?.block).toBeTypeOf('number');
      expect(s.mine).toBeUndefined();
      // The row is the newcomer's, not alice's.
      expect(lastStamp()!.mine).toBe(false);
      // A different file is not stamped: the stamp is for these exact bytes.
      const other = await e.stampStatus('tester', pdf('offer.pdf', 'Offer letter for the Compact engineer role!'));
      expect(other.theirs).toBeUndefined();

      // Alice countersigns: both stamps, each with its own block.
      const both = await e.stampFile('tester', offer);
      expect(both.mine?.block).toBeGreaterThan(both.theirs!.block!);
    } finally {
      e.actAs('tester');
    }
    const s = await e.stampStatus('alice', offer);
    expect(s.mine && s.theirs).toBeTruthy();
  });

  it('refuses a second stamp and a stamp outside a match, in sentences', async () => {
    const rows = stampRows();
    await expect(e.stampFile('alice', offer)).rejects.toThrow('You already stamped this file.');
    await expect(e.stampFile('bob', offer)).rejects.toThrow('Stamps are only for matches.');
    expect(stampRows()).toBe(rows);
  });

  it('notes still read as notes next to stamps', async () => {
    await e.leaveNote('alice', { text: 'Sending the offer letter now.', contact: 'tester@example.com' }, null);
    const row = e.getView().feed.find((f) => f.circuit === 'leaveNote' && f.mine)!;
    expect(row.bits.map((b) => b.label)).toEqual(['note index', 'ciphertext (256 B)']);
    expect((await e.notes('alice')).mine?.text).toBe('Sending the offer letter now.');
  });

  it('the seeded role brief arrives stamped by its sender', async () => {
    // quietledger sent paolo its role brief in their seeded conversation, and stamped it when it did.
    e.actAs('paolo');
    try {
      await until(() => e.chatThread('quietledger').messages.some((m) => !!m.file));
      const m = e.chatThread('quietledger').messages.find((x) => !!x.file)!;
      const brief = await e.openChatFile('quietledger', m.id);
      expect(brief.name).toBe('quietledger-role.pdf');
      const s = await e.stampStatus('quietledger', brief);
      expect(s.theirs?.block).toBeTypeOf('number');
      expect(s.mine).toBeUndefined();
    } finally {
      e.actAs('tester');
    }
  });
});
