// Sandbox engine: the real compiled Mutual contract, run in the browser with
// compact-runtime. The circuits and asserts are the ones that run on Midnight,
// but there are no proofs and no chain, and every seat's device lives in this tab.
// SPDX-License-Identifier: Apache-2.0

import type { JubjubPoint } from '@midnight-ntwrk/compact-runtime';
import {
  Contract,
  emptyPrivateState,
  ledger as decodeLedger,
  type Ledger,
  type MutualPrivateState,
  witnesses,
} from '../../../../contract/index';
import * as M from '../../../../src/mutual';
import { Sim } from '../../../../src/test/sim';
import type { CircuitName, DirectoryRow, Engine, EngineView, FeedItem, Person, SealStage } from './types';

type MutualSim = Sim<Contract<MutualPrivateState>, MutualPrivateState, Ledger>;

interface Seat extends Person {
  sk: bigint;
  pk: JubjubPoint;
  ps: MutualPrivateState;
}

const CAST: Person[] = [
  { handle: 'alice', role: 'Staff engineer', org: 'Initech' },
  { handle: 'acme', role: 'Hiring · platform team', org: 'Acme Robotics' },
  { handle: 'globex', role: 'Hiring · infrastructure', org: 'Globex' },
  { handle: 'umbra', role: 'Founding engineer search', org: 'Umbra Labs' },
  { handle: 'hooli', role: 'Hiring · payments', org: 'Hooli' },
  { handle: 'bob', role: 'Engineering manager', org: 'Pied Piper' },
  { handle: 'carol', role: 'Product designer', org: 'Initech' },
];

const short = (u: Uint8Array) => M.toHex(u).slice(0, 4) + '…' + M.toHex(u).slice(-4);
const fp = (p: JubjubPoint) => p.x.toString(16).padStart(8, '0').slice(0, 4) + '·' + p.y.toString(16).slice(-4);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function snapshot(l: Ledger) {
  return {
    inbox: new Set([...l.inbox].map(([t]) => M.toHex(t))),
    spent: new Set([...l.spent].map((n) => M.toHex(n))),
    responses: new Set([...l.responses].map((r) => M.toHex(r))),
    matches: new Set([...l.matches].map((m) => M.toHex(m))),
  };
}

export class SandboxEngine implements Engine {
  private sim!: MutualSim;
  private seats = new Map<string, Seat>();
  private me = '';
  private joined = false;
  private timers: number[] = [];
  private listeners = new Set<() => void>();
  private feed: FeedItem[] = [];
  private block = 1_204_310;
  private feedId = 0;
  private busy = false;
  private ready = false;
  private adminSecret = crypto.getRandomValues(new Uint8Array(32));
  private view: EngineView;

  constructor() {
    this.view = this.computeView();
  }

  async init(): Promise<void> {
    this.ready = false;
    this.feed = [];
    this.seats.clear();
    this.sim = (await Sim.deploy({
      contract: new Contract<MutualPrivateState>(witnesses),
      ledger: decodeLedger,
      privateState: this.adminState(),
    })) as MutualSim;
    for (const p of CAST) {
      const id = M.newIdentity();
      this.seats.set(p.handle, { ...p, sk: id.secretKey, pk: id.publicKey, ps: { ...emptyPrivateState(), secretKey: id.secretKey } });
      this.sim.privateState = this.adminState();
      await this.run('admit', null, () => this.sim.call('admit', M.handleBytes(p.handle), id.publicKey));
    }
    // A room that has been alive for a while: two companies have sealed for
    // Alice, Bob and Carol matched last week, and Hooli has a one-sided signal out.
    await this.signalRaw('globex', 'alice');
    await this.signalRaw('acme', 'alice');
    await this.signalRaw('bob', 'carol');
    await this.signalRaw('carol', 'bob');
    await this.syncAll();
    await this.signalRaw('hooli', 'carol');
    this.ready = true;
    this.emit();
  }

  private adminState(): MutualPrivateState {
    return { ...emptyPrivateState(), adminSecret: this.adminSecret };
  }

  /** Runs one transaction, then records what the public ledger gained. */
  private async run(circuit: CircuitName, author: string | null, fn: () => Promise<unknown>) {
    const before = snapshot(this.sim.ledger());
    await fn();
    const after = snapshot(this.sim.ledger());
    const bits: FeedItem['bits'] = [];
    const diff = (label: string, a: Set<string>, b: Set<string>) => {
      for (const x of b) if (!a.has(x)) bits.push({ label, hex: x.slice(0, 4) + '…' + x.slice(-4) });
    };
    diff('envelope', before.inbox, after.inbox);
    diff('nullifier', before.spent, after.spent);
    diff('response', before.responses, after.responses);
    diff('match id', before.matches, after.matches);
    this.block += 1 + ((Math.random() * 3) | 0);
    this.feed = [{ id: ++this.feedId, block: this.block, circuit, bits, mine: author === this.me }, ...this.feed].slice(0, 40);
  }

  private async act(seat: Seat, prepared: MutualPrivateState, circuit: 'signal' | 'respond' | 'confirm') {
    this.sim.privateState = prepared;
    await this.run(circuit, seat.handle, () => this.sim.call(circuit));
    seat.ps = { ...prepared, call: undefined };
  }

  private async signalRaw(from: string, to: string) {
    const a = this.seats.get(from)!;
    const b = this.seats.get(to)!;
    await this.act(a, M.prepareSignal(a.ps, this.sim.ledger(), b.pk), 'signal');
  }

  /** What each member's client does when it next comes online: confirm answered signals, answer new entries. */
  private async syncSeat(seat: Seat): Promise<void> {
    for (let round = 0; round < 10; round++) {
      const todo = M.pendingActions(this.sim.ledger(), seat.ps);
      if (todo.length === 0) return;
      const a = todo[0]!;
      if (a.kind === 'confirm') await this.act(seat, M.prepareConfirm(seat.ps, a.sig), 'confirm');
      else await this.act(seat, M.prepareRespond(seat.ps, this.sim.ledger(), a.sig), 'respond');
    }
  }

  private async syncAll() {
    for (const s of this.seats.values()) await this.syncSeat(s);
  }

  private computeView(): EngineView {
    const ready = this.ready && !!this.sim;
    if (!ready || !this.joined) {
      const l = ready ? this.sim.ledger() : null;
      return {
        ready,
        mode: 'sandbox',
        joined: false,
        me: this.me,
        seats: CAST,
        directory: ready
          ? [...this.seats.values()].map((s) => ({ handle: s.handle, role: s.role, org: s.org, fp: fp(s.pk), isYou: false, youSealed: false, mutual: false }))
          : [],
        sealedForMe: 0,
        slotsLeft: 8,
        matches: [],
        stats: l ? { members: Number(l.memberCount), signals: Number(l.signalCount), matches: Number(l.matchCount) } : { members: 0, signals: 0, matches: 0 },
        feed: this.feed.map((f) => ({ ...f })),
        block: this.block,
        busy: this.busy,
      };
    }
    const l = this.sim.ledger();
    const me = this.seats.get(this.me)!;
    const directory: DirectoryRow[] = [...this.seats.values()].map((s) => ({
      handle: s.handle,
      role: s.role,
      org: s.org,
      fp: fp(s.pk),
      isYou: s.handle === this.me,
      youSealed: s.handle !== this.me && M.alreadySignalled(l, me.sk, s.pk),
      mutual: s.handle !== this.me && M.isMatched(l, me.sk, s.pk),
    }));
    return {
      ready: true,
      mode: 'sandbox',
      joined: true,
      me: this.me,
      seats: [...this.seats.values()].map(({ handle, role, org }) => ({ handle, role, org })),
      directory,
      sealedForMe: M.admirerCount(l, me.sk),
      slotsLeft: M.slotsLeft(l, me.sk),
      matches: directory.filter((d) => d.mutual).map((d) => d.handle),
      stats: { members: Number(l.memberCount), signals: Number(l.signalCount), matches: Number(l.matchCount) },
      feed: this.feed.map((f) => ({ ...f })),
      block: this.block,
      busy: this.busy,
    };
  }

  private emit() {
    this.view = this.computeView();
    this.listeners.forEach((l) => l());
  }

  getView = (): EngineView => this.view;

  subscribe = (cb: () => void) => {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  };

  /**
   * Your seat: a fresh key made in this tab and admitted by the room's operator, exactly as on Preview.
   * Then the room comes alive around you: a couple of members quietly seal for the newcomer. You see the count
   * rise and never who, which is the whole point. Seal for the people you'd want and find out which fit.
   */
  async join(handle: string, profile?: { role?: string; org?: string }) {
    const h = handle.trim().toLowerCase();
    if (!/^[a-z0-9_.-]{2,24}$/.test(h)) throw new Error('Use 2–24 letters, numbers, dots, dashes or underscores.');
    if (this.seats.has(h)) throw new Error(`@${h} is taken in this room. Try another handle.`);
    this.busy = true;
    this.emit();
    try {
      const id = M.newIdentity();
      const seat: Seat = {
        handle: h,
        role: profile?.role?.trim() || 'Member',
        org: profile?.org?.trim() || 'New here',
        sk: id.secretKey,
        pk: id.publicKey,
        ps: { ...emptyPrivateState(), secretKey: id.secretKey },
      };
      await sleep(450);
      this.sim.privateState = this.adminState();
      await this.run('admit', null, () => this.sim.call('admit', M.handleBytes(h), id.publicKey));
      this.seats.set(h, seat);
      this.me = h;
      this.joined = true;
      await sleep(350);
    } finally {
      this.busy = false;
      this.emit();
    }
    // The room notices you. Each of these is a real signal in the contract, sealed by another member's key.
    this.later(2600, () => this.signalRaw('acme', h));
    this.later(7800, () => this.signalRaw('globex', h));
  }

  private later(ms: number, fn: () => Promise<void>) {
    const id = window.setTimeout(async () => {
      if (!this.joined || this.busy) {
        this.later(900, fn);
        return;
      }
      try {
        await fn();
        // Every client syncs, so if you had already sealed for them, your client records the match now.
        await this.syncAll();
      } catch {
        /* the room was reset */
      }
      this.emit();
    }, ms);
    this.timers.push(id);
  }

  actAs(handle: string) {
    if (!this.seats.has(handle)) return;
    this.me = handle;
    this.emit();
  }

  async seal(target: string, onStage?: (s: SealStage) => void): Promise<{ mutualWith?: string }> {
    const me = this.seats.get(this.me)!;
    const them = this.seats.get(target);
    if (!them) throw new Error('Not in the directory');
    this.busy = true;
    this.emit();
    try {
      // The stage beats are paced so the steps can be read. On Preview each
      // stage is real work: proving locally, then submitting through Lace.
      onStage?.('prove');
      await sleep(650);
      const prepared = M.prepareSignal(me.ps, this.sim.ledger(), them.pk);
      onStage?.('submit');
      await this.act(me, prepared, 'signal');
      await sleep(350);
      onStage?.('filed');
      this.emit();
      await sleep(500);
      onStage?.('sync');
      // Every other member's device syncs. If the target had sealed for us, their client confirms the match.
      for (const s of this.seats.values()) if (s.handle !== me.handle) await this.syncSeat(s);
      await this.syncSeat(me);
      const mutual = M.isMatched(this.sim.ledger(), me.sk, them.pk);
      return mutual ? { mutualWith: target } : {};
    } finally {
      this.busy = false;
      this.emit();
    }
  }

  async reset() {
    this.timers.forEach((t) => window.clearTimeout(t));
    this.timers = [];
    this.me = '';
    this.joined = false;
    this.emit();
    await this.init();
  }

  /** For the explainer only: short hex of a byte string. */
  static short = short;
}
