// What every Mutual engine (in-browser Sandbox, or Live on Preview through Lace) exposes to the UI.

export type CircuitName = 'admit' | 'signal' | 'respond' | 'confirm';

export interface Person {
  handle: string;
  role: string;
  org: string;
}

export interface DirectoryRow extends Person {
  /** A short fingerprint of the public key. */
  fp: string;
  /** Only this device can compute these two. */
  youSealed: boolean;
  mutual: boolean;
  isYou: boolean;
}

/** One transaction as the public ledger records it: no names, only bytes. */
export interface FeedItem {
  id: number;
  block: number;
  circuit: CircuitName;
  bits: { label: string; hex: string }[];
  /** Whether this device authored it (known locally, never published). */
  mine: boolean;
}

export type SealStage = 'prove' | 'submit' | 'filed' | 'sync';

export interface EngineView {
  ready: boolean;
  mode: 'sandbox' | 'live';
  me: string;
  /** Seats this device holds keys for. Several in Sandbox, one on Live. */
  seats: Person[];
  directory: DirectoryRow[];
  sealedForMe: number;
  slotsLeft: number;
  matches: string[];
  stats: { members: number; signals: number; matches: number };
  feed: FeedItem[];
  block: number;
  busy: boolean;
}

export interface Engine {
  getView(): EngineView;
  subscribe(cb: () => void): () => void;
  actAs(handle: string): void;
  seal(target: string, onStage?: (s: SealStage) => void): Promise<{ mutualWith?: string }>;
  reset(): Promise<void>;
}

export const SLOTS = 8;
