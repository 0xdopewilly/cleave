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

/** Live mode only: the wallet connection and this browser's membership. */
export interface LiveStatus {
  /** no-wallet: Lace isn't installed or has no Midnight wallet. */
  wallet: 'no-wallet' | 'disconnected' | 'connecting' | 'connected' | 'error';
  /** The Lace unshielded address, once connected. */
  address?: string;
  /** The last error, in plain words. */
  error?: string;
  /** The open room's contract address on Preview. */
  room: string;
  /** Whether this browser's member key is in the room's directory. */
  joined: boolean;
  /** Our handle, once joined. */
  handle?: string;
  /** Actions this device owes the protocol (it answered nothing yet, or has a match to record). Each one is a Lace transaction. */
  pending: { respond: number; confirm: number };
  /** A transaction is being proved or submitted. */
  txInFlight: boolean;
  /** What the current transaction is for ("Joining as @ana"), for a status line. */
  txLabel?: string;
  /** Where it is right now ("Making your proof on this computer", "Approve in Lace", ...). */
  txStage?: string;
  /** When the current stage started (ms since epoch), so the UI can count seconds. */
  txSince?: number;
  /** When the ledger was last read (ms since epoch). */
  lastRead?: number;
}

export interface EngineView {
  ready: boolean;
  mode: 'sandbox' | 'live';
  /** Whether this device holds a seat in the room yet (Sandbox: after join; Live: same as live.joined). */
  joined?: boolean;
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
  /** Present on the Live engine only. */
  live?: LiveStatus;
}

export interface Engine {
  getView(): EngineView;
  subscribe(cb: () => void): () => void;
  actAs(handle: string): void;
  seal(target: string, onStage?: (s: SealStage) => void): Promise<{ mutualWith?: string }>;
  reset(): Promise<void>;
  /** Live only: connect Lace. Call it straight from a click handler: the wallet popup needs the user gesture. */
  connect?(): Promise<void>;
  /** Admit this device's new key to the room under `handle`. Sandbox: instant. Live: one Lace transaction. */
  join?(handle: string, profile?: { role?: string; org?: string }): Promise<void>;
  /** Live only: run the respond/confirm transactions this device owes (one Lace approval each). */
  sync?(): Promise<{ mutualWith?: string }>;
  /** Live only: a JSON backup of this browser's member key and outgoing signals. Losing it loses the ability to confirm. */
  exportIdentity?(): string;
  importIdentity?(json: string): void;
}

export const SLOTS = 8;
