import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useMedia } from '../lib/media';
import { useChainView } from '../lib/chain';
import { clock } from '../lib/time';
import { Avatar, CopyChip, HalfGlyph } from './bits';
import { FileChip, hasFiles, readAttachment } from './NoteComposer';
import { SealedFile } from './PairView';
import { keepFile, keptKey } from './Stamp';
import { FILE_ACCEPT } from '../../../src/file-format';
import type { Attachment, ChatMessage, ChatThread, Engine, EngineView, Note } from './engine/types';

// A conversation between two matched members, read like correspondence: one column, turns by
// author, the two sealed notes from the chain as the opening entries. Messages are sealed on this
// device with the pair's key and carried by relays that only ever see ciphertext. Nothing here is a
// transaction: no fee, no wallet.

/** Messages by one author this close together read as one turn. */
const TURN_MS = 5 * 60_000;
/** The longest message, in characters and in UTF-8 bytes, and where the counter appears. Checked again by the engine. */
const TEXT_MAX = 2000;
const BYTES_MAX = 6000;
const COUNT_FROM = 1800;
const enc = new TextEncoder();

/** Unsent text per conversation, kept in memory while the page is open (never in storage). */
const drafts = new Map<string, string>();
/**
 * Names of files this tab sent, by member, conversation and message id. A sealed file's name is inside the file,
 * so without this the sender would see "Attachment" until they opened their own file. Memory only.
 */
const sentNames = new Map<string, string>();
const sentKey = (me: string, them: string, id: string) => `${me}\u0000${them}\u0000${id}`;

const howMany = (n: number) => (n > 99 ? 'More than 99 messages' : n === 1 ? '1 message' : `${n} messages`);

const startOfDay = (t: number) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

/** "Today", "Yesterday", "Thu 27 Nov" (with the year when it isn't this one). Shown uppercase. */
export function dayLabel(at: number, now = Date.now()): string {
  const days = Math.round((startOfDay(now) - startOfDay(at)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear();
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) }).format(at);
}

export { clock };
const fullTime = (at: number) => new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

/** A short relative time for the list: now, 4m, 3h, 2d, 27 Nov. */
export function ago(at: number, now: number): string {
  const s = Math.max(0, now - at) / 1000;
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86_400) return `${Math.floor(s / 86_400)}d`;
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(at);
}

type Turn = { key: string; from: 'me' | 'them'; at: number; last: number; msgs: ChatMessage[] };
type Item = { k: 'day'; key: string; label: string } | ({ k: 'turn' } & Turn);

/** Day dividers, and consecutive messages by one author within five minutes as one turn. A turn also starts at `breakAt`. */
function arrange(messages: readonly ChatMessage[], now: number, breakAt?: string | null): Item[] {
  const out: Item[] = [];
  let day = -1;
  let cur: (Item & { k: 'turn' }) | null = null;
  for (const m of messages) {
    const d = startOfDay(m.at);
    if (d !== day) {
      day = d;
      cur = null;
      out.push({ k: 'day', key: `day:${d}`, label: dayLabel(m.at, now) });
    }
    if (cur && cur.from === m.from && m.at - cur.last <= TURN_MS && m.id !== breakAt) {
      cur.msgs.push(m);
      cur.last = m.at;
    } else {
      cur = { k: 'turn', key: m.id, from: m.from, at: m.at, last: m.at, msgs: [m] };
      out.push(cur);
    }
  }
  return out;
}

const noSub = () => () => {};

/** The thread for `handle`, re-read whenever the engine changes. Null when the engine has no conversations. */
export function useThread(engine: Engine | null, handle: string): ChatThread | null {
  const get = useCallback(() => engine?.chatThread?.(handle) ?? null, [engine, handle]);
  return useSyncExternalStore(engine ? engine.subscribe : noSub, get);
}

/** The relay line under the pair: how many relays carry the thread right now. */
function NetLine({ view }: { view: EngineView }) {
  const n = view.chatNet;
  const sandbox = view.mode === 'sandbox';
  const off = !sandbox && !!n && n.up === 0;
  const text = sandbox
    ? 'End-to-end · in-tab relay'
    : !n
      ? 'End-to-end · connecting'
      : off
        ? 'Offline · retrying'
        : `End-to-end · ${n.up} of ${n.total} relays`;
  return (
    <p className={`convo-net mono${off ? ' is-off' : ''}`} role="status">
      <span className={`pulse-dot${!n || off ? ' is-idle' : ''}`} />
      {text}
    </p>
  );
}

function Check() {
  return (
    <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden>
      <path d="M2.5 6.2 5 8.5l4.5-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Where a message of mine stands: sending, sent (with how many relays took it), or not sent with a retry. */
function Delivery({ m, sandbox, onRetry }: { m: ChatMessage; sandbox: boolean; onRetry: () => void }) {
  if (m.state === 'sending')
    return (
      <p className="msg-state mono">
        <span className="spin" /> Sending…
      </p>
    );
  if (m.state === 'failed')
    return (
      <p className="msg-state mono is-bad" role="alert">
        Not sent ·{' '}
        <button type="button" className="msg-retry" onClick={onRetry}>
          Retry
        </button>
      </p>
    );
  const where = sandbox ? '' : m.acks ? ` · ${m.acks} relay${m.acks === 1 ? '' : 's'}` : '';
  return (
    <p className="msg-state mono" title={sandbox ? 'Stored on the in-tab relay' : undefined}>
      <Check /> Sent{where}
    </p>
  );
}

/** One of the two notes from the chain, as the opening of the correspondence. */
function NoteEntry({
  who,
  them,
  mine,
  note,
  engine,
  view,
  missing,
}: {
  who: string;
  them: string;
  mine: boolean;
  note?: Note;
  engine: Engine | null;
  view: EngineView;
  missing: React.ReactNode;
}) {
  const has = !!note && (!!note.text.trim() || !!note.contact.trim() || !!note.file);
  return (
    <div className={`cnote ${mine ? 'is-me' : 'is-them'}`}>
      <div className="cnote-head">
        <Avatar handle={who} mutual={!mine} size={26} />
        <b data-seal className="turn-who">
          @{who}
        </b>
        <span className="cnote-tag mono">Sealed note · on chain</span>
      </div>
      <div className="cnote-body">
        {!has ? (
          <p className="cnote-missing">{missing}</p>
        ) : (
          <>
            {note!.text.trim() && (
              <p className="msg-t" data-seal>
                {note!.text}
              </p>
            )}
            {note!.contact.trim() &&
              (mine ? (
                <p className="cnote-reach">
                  <span className="label">Reach me</span>{' '}
                  <span className="mono" data-seal>
                    {note!.contact}
                  </span>
                </p>
              ) : (
                <div className="cnote-reach">
                  <span className="label">Reach them</span>
                  <CopyChip text={note!.contact.trim()} label={`@${them}’s contact`} />
                </div>
              ))}
            {note!.file && <SealedFile engine={engine} view={view} them={them} whose={mine ? 'mine' : 'theirs'} file={note!.file} name={mine ? 'Your file' : undefined} />}
          </>
        )}
      </div>
    </div>
  );
}

export function Conversation({
  them,
  view,
  engine,
  room,
  onBack,
  onOpenPair,
}: {
  them: string;
  view: EngineView;
  engine: Engine | null;
  room: string;
  /** Phones and narrow windows: back to the list. */
  onBack?: () => void;
  onOpenPair: () => void;
}) {
  const me = view.me;
  const thread = useThread(engine, them);
  const pair = (view.pairs ?? []).find((p) => p.handle === them);
  const sandbox = view.mode === 'sandbox';
  const messages = thread?.messages ?? [];
  const count = messages.length;
  const phone = useMedia('(max-width: 760px)');

  // ---------- phones: the soft keyboard ----------
  // iOS Safari and Android Chrome don't shrink 100dvh for the keyboard; they pan the page instead, which pushes the
  // header off the top and leaves the newest message under the keys. Size the thread to the visual viewport.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!phone || !vv) return;
    const r = document.documentElement;
    const set = () => {
      r.style.setProperty('--vvh', `${vv.height}px`);
      if (vv.offsetTop) window.scrollTo(0, 0);
    };
    set();
    vv.addEventListener('resize', set);
    vv.addEventListener('scroll', set);
    return () => {
      vv.removeEventListener('resize', set);
      vv.removeEventListener('scroll', set);
      r.style.removeProperty('--vvh');
    };
  }, [phone]);

  // ---------- the two notes ----------
  // A note written before the match waits on this device until it is sent from the pair page.
  const drafted = !pair?.mineSent && (!!engine?.draftNote(them) || !!engine?.draftFile(them));
  const [notes, setNotes] = useState<{ mine?: Note; theirs?: Note } | null>(null);
  useEffect(() => {
    if (!engine) return;
    let alive = true;
    engine
      .notes(them)
      .then((n) => alive && setNotes(n))
      .catch(() => alive && setNotes({}));
    return () => {
      alive = false;
    };
  }, [engine, them, pair?.theirsIn, pair?.mineSent]);

  // ---------- scrolling ----------
  const scroller = useRef<HTMLDivElement>(null);
  const col = useRef<HTMLDivElement>(null);
  /** The reader is at the bottom, so new content keeps them there. */
  const stick = useRef(true);
  const [below, setBelow] = useState(0);
  const lastId = messages[count - 1]?.id;
  const seenLast = useRef<string | undefined>(undefined);

  const toBottom = (smooth = false) => {
    const el = scroller.current;
    if (!el) return;
    stick.current = true;
    setBelow(0);
    if (smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    else el.scrollTop = el.scrollHeight;
  };

  const lastTop = useRef(0);
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 72) {
      stick.current = true;
      setBelow(0);
    } else if (el.scrollTop < lastTop.current - 2) {
      // Only the reader scrolling up lets go of the bottom. Content growing under a scroll this page made doesn't.
      stick.current = false;
    }
    lastTop.current = el.scrollTop;
  };

  // Notes load, files open, messages arrive: if the reader is at the bottom, they stay there.
  useEffect(() => {
    const el = scroller.current;
    const c = col.current;
    if (!el || !c || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(c);
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (lastId === seenLast.current) return;
    const first = seenLast.current === undefined;
    seenLast.current = lastId;
    const last = messages[count - 1];
    if (first || stick.current || last?.from === 'me') toBottom();
    else setBelow((n) => n + 1);
    // Only a new last message matters here.
  }, [lastId]);

  // Messages that arrive after the history loaded rise in; the history itself doesn't.
  const known = useRef<Set<string> | null>(null);
  if (known.current === null && thread && !thread.loading) known.current = new Set(messages.map((m) => m.id));
  const isNew = (id: string) => known.current !== null && !known.current.has(id);
  // Where the messages that were unread when the thread opened begin: a "New" line stays there, though opening it marks them read.
  const firstNew = useRef<string | null | undefined>(undefined);
  if (firstNew.current === undefined && thread && !thread.loading) firstNew.current = thread.firstUnread ?? null;

  // ---------- read ----------
  const unread = thread?.unread ?? 0;
  const reading = !!thread && !thread.loading;
  useEffect(() => {
    if (!engine?.markChatRead || !unread || !reading) return;
    const mark = () => {
      if (document.visibilityState === 'visible' && document.hasFocus()) engine.markChatRead!(them);
    };
    mark();
    window.addEventListener('focus', mark);
    document.addEventListener('visibilitychange', mark);
    return () => {
      window.removeEventListener('focus', mark);
      document.removeEventListener('visibilitychange', mark);
    };
  }, [engine, them, unread, count, reading]);

  // ---------- clock (day labels roll over at midnight) ----------
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  const items = arrange(messages, now, firstNew.current);
  let latestMine: string | undefined;
  for (let i = count - 1; i >= 0; i--)
    if (messages[i]!.from === 'me') {
      latestMine = messages[i]!.id;
      break;
    }
  const retry = (id: string) => void engine?.retryChat?.(them, id);
  const missing = thread?.missing ?? 0;
  const missingMine = thread?.missingMine ?? 0;
  const loading = !thread || (thread.loading && count === 0);

  return (
    <section className="convo" aria-label={`Conversation with @${them}`}>
      <header className="convo-head">
        {onBack && (
          <button type="button" className="convo-back" onClick={onBack} aria-label="Back to messages">
            <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden>
              <path d="M10 3.5 5.5 8l4.5 4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        )}
        <div className="convo-id">
          <h2 className="convo-pair">
            <span data-seal className="convo-me">
              @{me}
            </span>
            <span className="pair-join" aria-hidden>
              <i />
              <b />
              <i />
            </span>
            <span data-seal className="is-them">
              @{them}
            </span>
          </h2>
          <NetLine view={view} />
        </div>
        <button type="button" className="btn sm ghost convo-match" onClick={onOpenPair} aria-label={`Notes and profiles, you and @${them}`}>
          <span className="convo-match-t">Notes</span>
        </button>
      </header>

      <div className="convo-main">
        {/* Its own scroll area: the site's smooth scrolling stays out of it. */}
        <div className="convo-scroll" ref={scroller} onScroll={onScroll} data-lenis-prevent>
          <div className="convo-col" ref={col}>
            <div className="convo-origin">
              <span className="label convo-kicker">
                <HalfGlyph state="mutual" /> It’s mutual · {room}
              </span>
              <div className="convo-notes">
                {notes === null ? (
                  <p className="cnote-wait mono">
                    <span className="spin" /> Opening your notes…
                  </p>
                ) : (
                  <>
                    <NoteEntry who={them} them={them} mine={false} note={notes.theirs} engine={engine} view={view} missing={`@${them} hasn’t sent a note.`} />
                    <NoteEntry
                      who={me}
                      them={them}
                      mine
                      note={notes.mine}
                      engine={engine}
                      view={view}
                      missing={
                        drafted ? (
                          <>
                            Your note is drafted, not sent.{' '}
                            <button type="button" className="cnote-act" onClick={onOpenPair}>
                              Review and send it
                            </button>
                          </>
                        ) : (
                          'You haven’t sent your note. It’s optional: you can write here instead.'
                        )
                      }
                    />
                  </>
                )}
              </div>
              <p className="convo-origin-p">Notes are on chain, one each. Everything below stays between you two.</p>
            </div>

            <div className="convo-log" role="log" aria-live="polite" aria-label={`Messages with @${them}`}>
              {loading ? (
                <p className="convo-loading mono">
                  <span className="spin" /> {sandbox ? 'Reading the thread…' : 'Reading the thread from the relays…'}
                </p>
              ) : count === 0 ? (
                <p className="convo-hello">
                  Say hello to <span data-seal>@{them}</span>. Only the two of you can read what you write here.
                </p>
              ) : (
                items.map((it) => {
                  if (it.k === 'day')
                    return (
                      <div key={it.key} className="convo-day" role="separator">
                        <span>{it.label}</span>
                      </div>
                    );
                  const mine = it.from === 'me';
                  const turnNew = isNew(it.msgs[0]!.id);
                  const startsNew = !!firstNew.current && it.msgs[0]!.id === firstNew.current;
                  return (
                    <Fragment key={it.key}>
                      {startsNew && (
                        <div className="convo-day is-new" role="separator" aria-label="New messages">
                          <span>New</span>
                        </div>
                      )}
                      <article className={`turn ${mine ? 'is-me' : 'is-them'}${turnNew ? ' is-new' : ''}`}>
                        <header className="turn-head">
                          {mine ? (
                            <b className="turn-who">You</b>
                          ) : (
                            <b data-seal className="turn-who">
                              @{them}
                            </b>
                          )}
                          <span className="turn-dot" aria-hidden>
                            ·
                          </span>
                          <time className="turn-at mono" dateTime={new Date(it.at).toISOString()} title={fullTime(it.at)}>
                            {clock(it.at)}
                          </time>
                        </header>
                        <div className="turn-body">
                          {it.msgs.map((m) => (
                            <div key={m.id} className={`msg is-${m.state}${!turnNew && isNew(m.id) ? ' is-new' : ''}`} title={fullTime(m.at)}>
                              {m.text && (
                                <p className="msg-t" data-seal>
                                  {m.text}
                                </p>
                              )}
                              {m.file && (
                                <SealedFile
                                  engine={engine}
                                  view={view}
                                  them={them}
                                  whose={mine ? 'mine' : 'theirs'}
                                  file={m.file}
                                  name={mine ? (sentNames.get(sentKey(me, them, m.id)) ?? 'Your file') : undefined}
                                  open={() => (engine?.openChatFile ? engine.openChatFile(them, m.id) : Promise.reject(new Error('Files can’t be opened here.')))}
                                />
                              )}
                              {mine && (m.id === latestMine || m.state === 'failed') && <Delivery m={m} sandbox={sandbox} onRetry={() => retry(m.id)} />}
                            </div>
                          ))}
                        </div>
                      </article>
                    </Fragment>
                  );
                })
              )}
              {missing > 0 && (
                <p className="convo-gap mono">
                  {howMany(missing)} from <span data-seal>@{them}</span> {missing === 1 ? 'is' : 'are'} missing from the relays.
                </p>
              )}
              {missingMine > 0 && (
                <p className="convo-gap mono">
                  {missingMine === 1 ? '1 of your messages is' : `${missingMine > 99 ? 'More than 99' : missingMine} of your messages are`} missing from the relays.
                </p>
              )}
            </div>
          </div>
        </div>
        {below > 0 && (
          <button type="button" className="convo-fresh mono" onClick={() => toBottom(true)}>
            {below === 1 ? 'New message' : 'New messages'} ↓
          </button>
        )}
      </div>

      <Composer key={`${me}:${them}`} me={me} them={them} mode={view.mode} engine={engine} onSent={() => toBottom()} />
    </section>
  );
}

// ---------- composer ----------

function Composer({ me, them, mode, engine, onSent }: { me: string; them: string; mode: EngineView['mode']; engine: Engine | null; onSent: () => void }) {
  const draftKey = `${me}\u0000${them}`;
  const [text, setText] = useState(() => drafts.get(draftKey) ?? '');
  const [file, setFile] = useState<Attachment | undefined>();
  const [stage, setStage] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [over, setOver] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  /** An input method is composing (CJK and others): its Enter picks a candidate, it doesn't send. */
  const composing = useRef(false);
  const errId = useId();
  // On touch keyboards Return is a new line; Send is the button.
  const touch = useMedia('(hover: none) and (pointer: coarse)');
  // Chain view: a placeholder can't be hatched, so it stops naming who this is to.
  const chain = useChainView().on;

  useEffect(() => {
    if (text) drafts.set(draftKey, text);
    else drafts.delete(draftKey);
  }, [draftKey, text]);

  // One line to eight, then it scrolls.
  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    const cs = getComputedStyle(el);
    const max = (parseFloat(cs.lineHeight) || 24) * 8 + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    el.style.height = 'auto';
    const h = el.scrollHeight;
    el.style.height = `${Math.min(h, max)}px`;
    el.style.overflowY = h > max ? 'auto' : 'hidden';
  }, [text]);

  // A file dropped anywhere but the composer would make the browser leave the app to show it.
  useEffect(() => {
    const guard = (e: DragEvent) => {
      if (!hasFiles(e) || card.current?.contains(e.target as Node)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
    };
    window.addEventListener('dragover', guard);
    window.addEventListener('drop', guard);
    return () => {
      window.removeEventListener('dragover', guard);
      window.removeEventListener('drop', guard);
    };
  }, []);

  const take = async (f?: File) => {
    setErr('');
    if (!f) return;
    try {
      setFile(await readAttachment(f));
      requestAnimationFrame(() => ta.current?.focus());
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  // No maxLength on the box: a paste over the limit stays whole, and the counter says how much to cut.
  const chars = [...text.trim()].length;
  const bytes = chars >= COUNT_FROM / 3 ? enc.encode(text.trim()).length : chars;
  const overChars = chars - TEXT_MAX;
  const overBytes = bytes - BYTES_MAX;
  const tooLong =
    overChars > 0
      ? `The message is ${overChars} character${overChars === 1 ? '' : 's'} too long. The limit is ${TEXT_MAX}.`
      : overBytes > 0
        ? `The message is ${overBytes} byte${overBytes === 1 ? '' : 's'} too long. Emoji and some scripts take more room, so shorten it or send it in two parts.`
        : '';
  const canSend = !!engine?.sendChat && !busy && (chars > 0 || !!file) && !tooLong;
  const showCount = chars >= COUNT_FROM || bytes >= BYTES_MAX - 600;

  const send = async () => {
    if (!canSend || !engine?.sendChat) return;
    const t = text;
    const f = file;
    setErr('');
    // Text alone goes at once: the box clears and the message shows as Sending. A file has steps to show first.
    if (f) setBusy(true);
    else setText('');
    try {
      const id = await engine.sendChat(them, t, f, setStage);
      // This composer may be gone by now (the person opened another conversation while a file uploaded):
      // forget the draft directly, so the sent text doesn't come back in the box.
      if (drafts.get(draftKey) === t) drafts.delete(draftKey);
      if (f) {
        if (id) sentNames.set(sentKey(me, them, id), f.name);
        // The file is on this device already: its card can be stamped without fetching it back.
        const ref = id ? engine.chatThread?.(them).messages.find((m) => m.id === id)?.file?.ref : undefined;
        if (ref) keepFile(keptKey(mode, me, them, ref), f);
        setText((cur) => (cur === t ? '' : cur));
        setFile(undefined);
      }
      onSent();
      requestAnimationFrame(() => ta.current?.focus());
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
      if (!f) setText((cur) => cur || t);
    } finally {
      setBusy(false);
      setStage('');
    }
  };

  return (
    <div className="composer">
      <div className="composer-in">
        <div
          ref={card}
          className={`composer-card${over ? ' is-over' : ''}${busy ? ' is-busy' : ''}`}
          onDragEnter={(e) => {
            if (!hasFiles(e) || busy) return;
            e.preventDefault();
            setOver(true);
          }}
          onDragOver={(e) => {
            if (!hasFiles(e) || busy) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
          }}
          onDrop={(e) => {
            if (!hasFiles(e)) return;
            e.preventDefault();
            setOver(false);
            if (busy) return;
            const fs = e.dataTransfer.files;
            if (fs.length > 1) return setErr('One file at a time.');
            void take(fs[0]);
          }}
        >
          {file && (
            <div className="composer-file">
              <FileChip
                file={file}
                onRemove={
                  busy
                    ? undefined
                    : () => {
                        setFile(undefined);
                        setErr('');
                        requestAnimationFrame(() => ta.current?.focus());
                      }
                }
              />
            </div>
          )}
          <textarea
            ref={ta}
            className="composer-ta"
            data-lenis-prevent
            rows={1}
            value={text}
            disabled={busy}
            placeholder={over ? 'Drop to attach' : chain ? 'Write a message…' : `Write to @${them}…`}
            aria-label={`Message to @${them}`}
            aria-describedby={err || tooLong ? errId : undefined}
            aria-invalid={tooLong ? true : undefined}
            onChange={(e) => setText(e.target.value)}
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={() => {
              // Safari fires compositionend before the keydown of the Enter that ended it: let that keydown pass first.
              window.setTimeout(() => {
                composing.current = false;
              }, 0);
            }}
            onKeyDown={(e) => {
              // keyCode 229: the key went to the input method (Safari reports the confirming Enter this way).
              const ime = e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229 || composing.current;
              if (e.key === 'Enter' && !e.shiftKey && !touch && !ime) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <div className="composer-bar">
            <button
              type="button"
              className="composer-attach"
              onClick={() => input.current?.click()}
              disabled={busy || !!file}
              aria-label={file ? 'One file per message' : 'Attach a PDF or Word file'}
              title={file ? 'One file per message' : undefined}
            >
              <svg viewBox="0 0 16 16" width="15" height="15" fill="none" aria-hidden>
                <path
                  d="M14.3 7.4 8.2 13.5a4 4 0 0 1-5.7-5.7l6.1-6.1a2.67 2.67 0 0 1 3.8 3.8l-6.1 6.1a1.33 1.33 0 0 1-1.9-1.9l5.7-5.6"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>Attach</span>
            </button>
            {busy && stage ? (
              <span className="composer-stage mono" role="status">
                <span className="spin" /> {stage}…
              </span>
            ) : (
              !touch && <span className="composer-hint mono">Enter to send · Shift+Enter for a new line</span>
            )}
            {showCount && (
              <span
                className={`composer-count mono${tooLong ? ' is-over' : chars > TEXT_MAX - 50 || bytes > BYTES_MAX - 150 ? ' is-near' : ''}`}
                aria-label={`${chars} of ${TEXT_MAX} characters`}
              >
                {chars}/{TEXT_MAX}
              </span>
            )}
            <button type="button" className="btn solid sm composer-send" onClick={() => void send()} disabled={!canSend}>
              {busy ? <span className="spin" /> : 'Send'}
            </button>
          </div>
        </div>
        <input
          ref={input}
          type="file"
          accept={FILE_ACCEPT}
          hidden
          tabIndex={-1}
          onChange={(e) => {
            const f = e.target.files?.[0];
            // Cleared so picking the same file again still fires.
            e.target.value = '';
            void take(f);
          }}
        />
        {(err || tooLong) && (
          <p id={errId} className="fld-err composer-err" role="alert">
            {err || tooLong}
          </p>
        )}
      </div>
    </div>
  );
}
