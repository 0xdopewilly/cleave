// What every Cleave engine (in-browser Sandbox, or Live on Preview through Lace) exposes to the UI.
import type { Profile } from '../../../../src/profile';
import type { Note } from '../../../../src/note';
import type { Attachment, FileRef } from '../../../../src/file-format';
export type { Profile, Note, Attachment, FileRef };

export type CircuitName = 'admit' | 'signal' | 'respond' | 'confirm' | 'leaveNote' | 'setProfile' | 'stamp';

/** What each circuit's row in the public feed means, in a sentence: the feed's tooltip. */
export const CIRCUIT_INFO: Record<CircuitName, string> = {
  admit: 'The room operator admitted a member key with its public profile.',
  signal: 'A member sealed a half: an envelope and two nullifiers. Not who, not for whom.',
  respond: 'A member answered envelopes addressed to them.',
  confirm: 'A match was recorded. Only the two members know whose.',
  leaveNote: 'A matched member left a note for the pair, encrypted with the pair’s key.',
  setProfile: 'A member rewrote their own public profile.',
  stamp: 'A member of a match stamped a file: a fixed marker at an index only the pair can work out. The transaction names the match and its block dates it; not which member, not which file.',
};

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
  /** Live: a move from before this page opened, listed by the indexer (circuit, block and hash only). Show it as history. */
  history?: boolean;
  /** Live: the transaction's hash (hex), when the indexer listed it. */
  tx?: string;
  /** Live: the block's time, ms since the epoch, when known. */
  at?: number;
}

export type SealStage = 'prove' | 'submit' | 'filed' | 'sync';

/**
 * What seal() resolves with. It resolves once the seal itself is on chain (or sent and still confirming), and throws
 * only when the seal did not happen. Show "Sealed." whenever it resolves; `followUp`, if present, is one more sentence
 * to show under it (answers still to send, or still confirming). Sandbox returns only `mutualWith`.
 */
export interface SealResult {
  /** The seal made a match (both sides sealed and the match is recorded): reveal it. */
  mutualWith?: string;
  /** Live: the seal landed or was sent. Always true when Live resolves. */
  sealed?: boolean;
  /** Live: sent, but not seen on the ledger yet after the wait. The page picks it up when it lands. */
  pending?: boolean;
  /** Live: a sentence to show under "Sealed.", e.g. "2 answers still to send. Press “Check new seals” when you’re ready." */
  followUp?: string;
}

/** Where one member's stamp of a file landed, as far as this device knows. Both fields are absent until it learns them. */
export interface StampMark {
  block?: number;
  /** The block's time, in ms since the epoch. */
  at?: number;
}

/** Who has stamped one file for a pair, from the ledger the engine last read. Absent side: not stamped. */
export interface StampStatus {
  /** SHA-256 of the file's plaintext, computed on this device. It never leaves it. */
  digestHex: string;
  mine?: StampMark;
  theirs?: StampMark;
}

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
  /** The last few reads failed in a row: what is on screen is from `lastRead` and isn't updating. */
  stale?: boolean;
  /** sync() is running (respond/confirm transactions owed). A second call joins it. */
  syncing?: boolean;
  /** Transactions sent that the indexer hasn't shown yet after the wait. Each disappears when it lands (or after an hour). */
  confirming?: { label: string; since: number }[];
}

/** One message in a pair's conversation, as this device sees it. Only the two members can read it. */
export interface ChatMessage {
  /** The event id: unique per message. */
  id: string;
  from: 'me' | 'them';
  /** This author's message number in the pair, from 1. */
  seq: number;
  /** When it was written, in ms since the epoch. */
  at: number;
  text: string;
  /** A sealed PDF or Word file (kind, size, ref). Opened with openChatFile(). */
  file?: FileRef;
  /** 'sent' once at least one relay stored it. Messages from them are always 'sent'. */
  state: 'sending' | 'sent' | 'failed';
  /** How many relays answered OK for a message this device sent. */
  acks?: number;
  /** When this device received it (ms), for a message a relay pushed live rather than from its stored history. */
  rcvAt?: number;
}

/** A pair's conversation: the messages in reading order. */
export interface ChatThread {
  handle: string;
  messages: ChatMessage[];
  /** Messages from them that never arrived or were removed from the relays: their numbers skip. */
  missing: number;
  /** The same for your own messages (one your match removed, or one that never reached a relay). */
  missingMine: number;
  /** Messages from them sent after the last one this device marked read, or that arrived after it was marked. */
  unread: number;
  /** The id of the first of those, in reading order. */
  firstUnread?: string;
  /** Still reading the thread's history from the relays. */
  loading: boolean;
}

/** One line in the conversation list. */
export interface ChatSummary {
  handle: string;
  unread: number;
  last?: { from: 'me' | 'them'; text: string; at: number; hasFile: boolean };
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
  /** Conversations: one per match, newest activity first, matches with no messages last. Absent where chat isn't available. */
  chats?: ChatSummary[];
  /** How many relays the conversations are connected to right now. */
  chatNet?: { up: number; total: number };
  /** The room takes stamps: the 'stamp' circuit is in this build and deployed in the room (Live re-checks on every read). */
  stampLive?: boolean;
}

export interface Engine {
  getView(): EngineView;
  subscribe(cb: () => void): () => void;
  /** The other mode is on screen: stop polling and close network connections until resume(). */
  pause?(): void;
  resume?(): void;
  actAs(handle: string): void;
  /** Seals a half for `target`. Resolves once the seal is made (see SealResult: a follow-up that failed doesn't make it throw). */
  seal(target: string, onStage?: (s: SealStage) => void): Promise<SealResult>;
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
  /** Live only: run the respond/confirm transactions this device owes (one Lace approval each). One run at a time: a call while one runs gets the same promise (live.syncing is true meanwhile). */
  sync?(): Promise<{ mutualWith?: string }>;
  /** Live only: a JSON backup of this browser's member key and outgoing signals. Losing it loses the ability to confirm. */
  exportIdentity?(): string;
  /** Live only: restore a seat from exportIdentity()'s backup. Resolves with whether that key is in the room. */
  importIdentity?(json: string): Promise<{ joined: boolean; handle?: string }>;
  /** Live only: stop using Lace in this tab (Lace keeps the site allowed until it is removed in Lace). */
  disconnect?(): void;
  /** Live only: remove this browser's seat (key, seals, note drafts, draft files) and start over as a visitor. Offer the backup first. */
  signOut?(): Promise<void>;

  // Conversations: unlimited messages between two matched members, end-to-end encrypted with the pair's key
  // and carried off chain by relays. No transaction, no wallet: only the member key on this device.

  /** The conversation with `handle`. The same object until it changes, so it can feed useSyncExternalStore. */
  chatThread?(handle: string): ChatThread;
  /**
   * Seals and sends a message to a match. Resolves with its id once it shows in the thread. Throws a sentence a
   * person can act on if it can't be sent. A file is sealed for the pair and uploaded first; `onStage` reports
   * those steps ("Sealing your file", ...).
   */
  sendChat?(handle: string, text: string, file?: Attachment, onStage?: (stage: string) => void): Promise<string | undefined>;
  /** Sends a message that no relay accepted again, unchanged. */
  retryChat?(handle: string, id: string): Promise<void>;
  /** Marks everything in the conversation as read on this device. */
  markChatRead?(handle: string): void;
  /** Fetches and opens the file on a message. Decrypted on this device; the ref in the message is checked first. */
  openChatFile?(handle: string, id: string): Promise<Attachment>;

  // Stamps: an opt-in, permanent, non-deniable record on chain that a member of a match stamped a file with this
  // SHA-256 for the pair. Only the other member can check it (they need the pair's key and the file).

  /** After a match: who stamped `file` for the pair, from the ledger this engine already read. Hashed on this device; nothing is fetched. */
  stampStatus?(handle: string, file: Attachment): Promise<StampStatus>;
  /** After a match: stamps `file` for the pair. Throws a sentence a person can act on if it can't. Live: one Lace transaction. */
  stampFile?(handle: string, file: Attachment, onStage?: (s: SealStage | string) => void): Promise<StampStatus>;
  /** Live only, on request: the block (and its time) a stamp landed in, found by asking the public indexer, which learns which match is checked. */
  findStampBlock?(handle: string, file: Attachment, who: 'me' | 'them'): Promise<{ block: number; at?: number } | undefined>;
}

export const SLOTS = 8;
