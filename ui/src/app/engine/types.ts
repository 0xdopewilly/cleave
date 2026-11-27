// What every Cleave engine (in-browser Sandbox, or Live on Preview through Lace) exposes to the UI.
import type { Profile } from '../../../../src/profile';
import type { Note } from '../../../../src/note';
import type { Attachment, FileRef } from '../../../../src/file-format';
export type { Profile, Note, Attachment, FileRef };

export type CircuitName = 'admit' | 'signal' | 'respond' | 'confirm' | 'leaveNote' | 'setProfile';

export interface Person {
  handle: string;
  /** Legacy one-liners, derived from the profile (role = headline). Prefer `profile`. */
  role: string;
  org: string;
  /** The member's public profile from the chain (empty fields when none is stored). */
  profile: Profile;
}

/** A recorded match, as only this device can see it. */
export interface PairInfo {
  handle: string;
  /** This seat has posted its note for the pair. */
  mineSent: boolean;
  /** The other side has posted theirs (it may still need decrypting with notes()). */
  theirsIn: boolean;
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
  /** One entry per match in `matches`, same order. */
  pairs: PairInfo[];
  /** This seat's own public profile, once joined. */
  myProfile?: Profile;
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
  /** Admit this device's new key to the room under `handle`, with a public profile. Sandbox: instant. Live: one Lace transaction. */
  join?(handle: string, profile: Profile): Promise<void>;
  /** Rewrite this seat's public profile. Sandbox: instant. Live: one Lace transaction. */
  setProfile(profile: Profile): Promise<void>;
  /** The note this seat wrote for `handle`. It stays on this device, unsent, unless it becomes mutual. */
  draftNote(handle: string): Note | undefined;
  /** Save (or clear, with undefined) the on-device note for `handle`. Never leaves the device by itself. */
  setDraftNote(handle: string, note: Note | undefined): void;
  /** The file (PDF or .docx, ≤ 2 MB) attached to this seat's draft note for `handle`. It stays on this device unless the note is sent after a match. */
  draftFile(handle: string): Attachment | undefined;
  /** Attach (or remove, with undefined) a file to the draft note for `handle`. Throws a sentence a person can act on if the file isn't allowed. */
  setDraftFile(handle: string, file: Attachment | undefined): void;
  /**
   * After a match: post this seat's note for `handle`, encrypted for the pair. Uses the draft when `note` is omitted.
   * `file`: undefined uses the draft file (if any), null sends no file. A file is sealed on this device and uploaded
   * to the file host first; the note then carries its ref. Live: one Lace transaction.
   */
  leaveNote(handle: string, note?: Note, file?: Attachment | null): Promise<void>;
  /** After a match: both notes for the pair, decrypted on this device. A note's `file` says an attachment exists (kind, size) without fetching it. */
  notes(handle: string): Promise<{ mine?: Note; theirs?: Note }>;
  /** After a match: fetch and open the attachment on `whose` note for the pair. Decrypted on this device; the ref in the note is checked first. */
  openAttachment(handle: string, whose: 'mine' | 'theirs'): Promise<Attachment>;
  /** Live only: run the respond/confirm transactions this device owes (one Lace approval each). */
  sync?(): Promise<{ mutualWith?: string }>;
  /** Live only: a JSON backup of this browser's member key and outgoing signals. Losing it loses the ability to confirm. */
  exportIdentity?(): string;
  /** Live only: restore a seat from exportIdentity()'s backup. Resolves with whether that key is in the room. */
  importIdentity?(json: string): Promise<{ joined: boolean; handle?: string }>;
  /** Live only: stop using Lace in this tab (Lace keeps the site allowed until it is removed in Lace). */
  disconnect?(): void;
  /** Live only: remove this browser's seat (key, seals, note drafts, draft files) and start over as a visitor. Offer the backup first. */
  signOut?(): Promise<void>;
}

export const SLOTS = 8;
