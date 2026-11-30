import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { EASE_OUT } from '../lib/motion';
import { CopyChip, HalfGlyph, ProfileCard } from './bits';
import { FileBadge, FileChip, NoteComposer } from './NoteComposer';
import { emptyNote, noteProblems, profileOf, type Note } from './profileKit';
import type { Attachment, Engine, EngineView, FileRef } from './engine/types';
import { FILE_KINDS, describeFile } from '../../../src/file-format';
import { TxStage } from './Since';
import { MidName, Stamp, keepFile, keptFile, keptKey, onKept, stampsOn } from './Stamp';
import { Arrow } from '../components/Brand';
import { useChainView } from '../lib/chain';

// Where a match leads: the two of you, side by side, and the notes you wrote each other.
// Notes go on chain encrypted with a key only this pair can work out, so this page is the
// only place they can ever be read. A note can carry a PDF or Word file: it is sealed and
// uploaded only when the note is sent, and opened (fetched, checked, decrypted) on this device.

const blank = (n?: Note) => !n || (!n.text.trim() && !n.contact.trim());

/** A handle that may wrap only after its dots, dashes and underscores, never in the middle of a word. */
export function Breakable({ handle }: { handle: string }) {
  const parts = handle.split(/(?<=[._-])/);
  return (
    <>
      {parts.map((x, i) => (
        <Fragment key={i}>
          {i > 0 && <wbr />}
          {x}
        </Fragment>
      ))}
    </>
  );
}

export function introText(me: string, them: string, room: string, note?: Note): string {
  const say = note?.text.trim();
  const reach = note?.contact.trim();
  return [`Hi @${them}, it’s @${me}. We matched on Cleave in ${room}.`, say || 'I’d like to talk.', reach ? `I’m at ${reach}.` : ''].filter(Boolean).join(' ');
}

export function PairView({
  them,
  view,
  engine,
  room,
  onBack,
  onConversation,
}: {
  them: string;
  view: EngineView;
  engine: Engine | null;
  room: string;
  onBack: () => void;
  /** Opens the pair's conversation. The card shows only when the engine has conversations. */
  onConversation?: () => void;
}) {
  const row = view.directory.find((d) => d.handle === them);
  const meRow = view.directory.find((d) => d.isYou);
  const pair = (view.pairs ?? []).find((p) => p.handle === them);
  const isMatch = view.matches.includes(them);
  const isLive = view.mode === 'live';
  const chain = useChainView().on;

  const [notes, setNotes] = useState<{ mine?: Note; theirs?: Note } | null>(null);
  const [draft, setDraft] = useState<Note | undefined>(() => engine?.draftNote(them));
  const [draftFile, setDraftFile] = useState<Attachment | undefined>(() => engine?.draftFile(them));
  const [editing, setEditing] = useState<Note | null>(() => (engine?.draftNote(them) || engine?.draftFile(them) ? null : emptyNote()));
  const [editFile, setEditFile] = useState<Attachment | undefined>();
  // The file this page just sent, so its name shows without fetching it back.
  const [sentFile, setSentFile] = useState<Attachment | undefined>();
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    if (!engine || !isMatch) return;
    try {
      setNotes(await engine.notes(them));
    } catch {
      setNotes((n) => n ?? {});
    }
  }, [engine, isMatch, them]);

  // Re-read when either side posts, and as the ledger moves.
  useEffect(() => {
    void load();
  }, [load, pair?.theirsIn, pair?.mineSent, view.feed.length]);

  // The file this page just sent is already on this device: its card can be stamped without fetching it back.
  const sentRef = notes?.mine?.file?.ref;
  useEffect(() => {
    if (sentFile && sentRef) keepFile(keptKey(view.mode, view.me, them, sentRef), sentFile);
  }, [sentFile, sentRef, view.mode, view.me, them]);

  useEffect(() => {
    if (!engine) return;
    const d = engine.draftNote(them);
    const f = engine.draftFile(them);
    setDraft(d);
    setDraftFile(f);
    setEditing((e) => e ?? (d || f ? null : emptyNote()));
  }, [engine, them]);

  const sent = !!pair?.mineSent || !!notes?.mine;
  const mine = notes?.mine ?? (sent ? draft : undefined);
  const theirs = notes?.theirs;
  const editBad = !!editing && !blank(editing) && noteProblems(editing).length > 0;
  const editEmpty = !!editing && blank(editing) && !editFile;
  const txBusy = isLive && !!view.live?.txInFlight;
  const chatRow = view.chats?.find((c) => c.handle === them);
  const chatUnread = chatRow?.unread ?? 0;
  const chatLast = chatRow?.last;

  // Sends the note and its file together. The note is passed even when it has no text, so a file-only note
  // is explicit; `file ?? null` tells the engine "no file" rather than "use the draft".
  const send = async (note: Note, file: Attachment | undefined) => {
    if (!engine || sending) return;
    setErr('');
    setSending(true);
    try {
      const clean = { text: note.text.trim(), contact: note.contact.trim() };
      const keep = !blank(clean);
      engine.setDraftNote(them, keep ? clean : undefined);
      engine.setDraftFile(them, file);
      setDraft(keep ? clean : undefined);
      setDraftFile(file);
      await engine.leaveNote(them, clean, file ?? null);
      setSentFile(file);
      setEditing(null);
      await load();
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
    } finally {
      setSending(false);
    }
  };

  const saveDraft = () => {
    if (!engine || !editing) return;
    const next = blank(editing) ? undefined : { text: editing.text.trim(), contact: editing.contact.trim() };
    try {
      engine.setDraftFile(them, editFile);
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
      return;
    }
    engine.setDraftNote(them, next);
    setDraft(next);
    setDraftFile(editFile);
    setEditing(next || editFile ? null : emptyNote());
  };

  const intro = introText(view.me, them, room, mine ?? draft ?? (editing && !blank(editing) ? editing : undefined));
  const copyIntro = async () => {
    try {
      await navigator.clipboard.writeText(intro);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked */
    }
  };

  const back = (
    <button className="pair-back" onClick={onBack}>
      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden>
        <path d="M10 3.5 5.5 8l4.5 4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      Matches
    </button>
  );

  if (!view.ready || !isMatch) {
    return (
      <div className="pair">
        {back}
        <section className="card pair-missing">
          {!view.ready ? (
            <p className="mono">
              <span className="spin" /> Opening the room…
            </p>
          ) : (
            <p>
              Nothing to open with <span data-seal>@{them}</span>. A pair page appears only when you both sealed for each other.
            </p>
          )}
        </section>
      </div>
    );
  }

  // ---------- your note ----------
  let yours: React.ReactNode;
  if (sent) {
    yours = (
      <>
        <Quote note={mine} hasFile={!!mine?.file} empty="Sent. This device no longer has a copy of the text." />
        {mine?.file && <SealedFile engine={engine} view={view} them={them} whose="mine" file={mine.file} name={sentFile?.name} />}
        <p className="pair-sent">
          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden>
            <path d="M2.5 6.2 5 8.5l4.5-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Sent. Encrypted so only the two of you can read it.
        </p>
      </>
    );
  } else if (editing) {
    yours = (
      <>
        <NoteComposer value={editing} onChange={setEditing} to={them} file={editFile} onFile={setEditFile} />
        {editBad && <p className="fld-err">{noteProblems(editing).join(' ')}</p>}
        <div className="row-acts">
          <button className="btn solid sm" onClick={() => send(editing, editFile)} disabled={editEmpty || editBad || sending || txBusy || !engine}>
            {sending ? (
              <>
                <span className="spin" /> Sending…
              </>
            ) : (
              'Send my note'
            )}
          </button>
          {draft || draftFile ? (
            <button className="btn sm ghost" onClick={() => setEditing(null)} disabled={sending}>
              Cancel
            </button>
          ) : (
            <button className="btn sm ghost" onClick={saveDraft} disabled={editEmpty || editBad || sending}>
              Save for later
            </button>
          )}
        </div>
      </>
    );
  } else {
    yours = (
      <>
        <Quote note={draft} hasFile={!!draftFile} empty="No note yet." />
        {draftFile && <FileChip file={draftFile} />}
        <p className="pair-draft label">Draft · only on this device</p>
        <div className="row-acts">
          <button className="btn solid sm" onClick={() => send(draft ?? emptyNote(), draftFile)} disabled={(!draft && !draftFile) || sending || txBusy || !engine}>
            {sending ? (
              <>
                <span className="spin" /> Sending…
              </>
            ) : (
              'Send my note'
            )}
          </button>
          <button
            className="btn sm ghost"
            onClick={() => {
              setEditing(draft ?? emptyNote());
              setEditFile(draftFile);
            }}
            disabled={sending}
          >
            Edit
          </button>
        </div>
      </>
    );
  }

  return (
    <div className="pair">
      {back}
      <header className="pair-head">
        <span className="label pair-kicker">
          <HalfGlyph state="mutual" /> It’s mutual · only you two see this
        </span>
        <h1 className="pair-title">
          <span data-seal>
            @<Breakable handle={view.me} />
          </span>
          <span className="pair-join" aria-hidden>
            <i />
            <b />
            <i />
          </span>
          <span data-seal className="is-them">
            @<Breakable handle={them} />
          </span>
        </h1>
      </header>

      {onConversation && view.chats && (
        <motion.section className="card pair-convo" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: EASE_OUT, delay: 0.02 }}>
          <div className="pair-convo-t">
            <span className="label">{chatLast ? 'Your conversation' : 'Start the conversation'}</span>
            <p className={`pair-convo-p${chatLast ? ' is-last' : ''}`}>
              {chatLast ? (
                <span data-seal>
                  {chatLast.from === 'me' ? 'You' : `@${them}`}: {chatLast.text.replace(/\s+/g, ' ').trim() || 'Sent a file'}
                </span>
              ) : (
                <>
                  Write to <span data-seal>@{them}</span> here. Encrypted end to end, off chain, no fee.
                </>
              )}
            </p>
          </div>
          <div className="pair-convo-r">
            {chatUnread > 0 && (
              <span className="pair-convo-n mono">
                <i className="hot-dot" aria-hidden />
                {chatUnread} unread
              </span>
            )}
            <button className="btn solid sm" onClick={onConversation}>
              {/* Chain view: a button can't carry a hatched name well, so it stops naming who this is to. */}
              {chatLast ? 'Open conversation' : chain ? 'Write a message' : `Write to @${them}`}{' '}
              <Arrow />
            </button>
          </div>
        </motion.section>
      )}

      <div className="pair-cols">
        <motion.section className="card pair-col is-them" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: EASE_OUT, delay: 0.04 }}>
          <ProfileCard handle={them} profile={profileOf(row?.profile)} fp={row?.fp} mutual compact label="Them" />
          <div className="pair-note">
            <div className="card-head">
              <span className="label">Their note</span>
              {theirs && <span className="label pair-in">arrived</span>}
            </div>
            {notes === null ? (
              <p className="pair-wait mono">
                <span className="spin" /> Looking for their note…
              </p>
            ) : theirs ? (
              <motion.div key="t" className="pair-theirs" initial={{ opacity: 0, clipPath: 'inset(0 0 100% 0)' }} animate={{ opacity: 1, clipPath: 'inset(0 0 0% 0)' }} transition={{ duration: 0.5, ease: EASE_OUT }}>
                {theirs.text.trim() && (
                  <blockquote className="pair-quote" data-seal>
                    {theirs.text}
                  </blockquote>
                )}
                {theirs.contact.trim() && (
                  <div className="pair-contact">
                    <span className="label">Reach them</span>
                    <CopyChip text={theirs.contact.trim()} label={`@${them}’s contact`} />
                  </div>
                )}
                {theirs.file && <SealedFile engine={engine} view={view} them={them} whose="theirs" file={theirs.file} />}
              </motion.div>
            ) : (
              <p className="pair-wait">Not sent yet. It appears here when they send it.</p>
            )}
          </div>
        </motion.section>

        <motion.section className="card pair-col is-me" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: EASE_OUT, delay: 0.1 }}>
          <ProfileCard handle={view.me} profile={profileOf(view.myProfile ?? meRow?.profile)} fp={meRow?.fp} you compact label="You" />
          <div className="pair-note">
            <div className="card-head">
              <span className="label">Your note</span>
              {!sent && <span className="label dim">not sent</span>}
            </div>
            {yours}
            {sending && isLive && <TxStage stage={view.live?.txStage ?? 'Preparing the transaction'} since={view.live?.txSince} />}
            {err && <p className="fld-err mono">{err}</p>}
          </div>
        </motion.section>
      </div>

      {/* With conversations, the way to say hello is right here, not a text to paste somewhere else. */}
      {!view.chats && (
        <motion.section className="card pair-intro" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: EASE_OUT, delay: 0.16 }}>
          <div className="pair-intro-t">
            <span className="label">Say hello</span>
            <p className="pair-intro-p" data-seal>
              {intro}
            </p>
          </div>
          <button className="btn solid sm" onClick={copyIntro}>
            {copied ? 'Copied' : 'Copy intro'}
          </button>
        </motion.section>
      )}

      <p className="pair-fine">
        Each note is stored on chain encrypted with a key only you two can work out. To everyone else it is 256 bytes of noise at an address they can’t
        find.{theirs?.file || mine?.file ? ` Attached files are encrypted the same way and kept off chain${isLive ? ' for 90 days' : ''}.` : ''}
        {isLive ? ' Sending is one Lace transaction.' : ''}
      </p>
    </div>
  );
}

function Quote({ note, empty, hasFile = false }: { note?: Note; empty: string; hasFile?: boolean }) {
  if (blank(note)) return hasFile ? null : <p className="pair-wait">{empty}</p>;
  return (
    <div className="pair-mine">
      {note!.text.trim() && (
        <blockquote className="pair-quote" data-seal>
          {note!.text}
        </blockquote>
      )}
      {note!.contact.trim() && (
        <p className="pair-reach">
          <span className="label">Reach me</span>{' '}
          <span className="mono" data-seal>
            {note!.contact}
          </span>
        </p>
      )}
    </div>
  );
}

type Opened = { k: 'idle' } | { k: 'opening' } | { k: 'open'; name: string; url: string; att: Attachment } | { k: 'error'; msg: string };

/**
 * A sealed file on a sent note (or, with `open`, on a message). Nothing is fetched until "Decrypt": then the engine
 * fetches the blob, checks it against the ref, and decrypts it here. The Open and Download links that follow
 * are plain anchors the person clicks, so no popup blocker gets in the way. With `view`, the card also carries
 * its stamp line (Stamp.tsx), and a file this tab already opened or sent is not fetched again.
 */
export function SealedFile({
  engine,
  view,
  them,
  whose,
  file,
  name,
  open: openWith,
}: {
  engine: Engine | null;
  view?: EngineView;
  them: string;
  whose: 'mine' | 'theirs';
  file: FileRef;
  name?: string;
  /** Fetches and decrypts the file. Defaults to the note's attachment for `whose`. */
  open?: () => Promise<Attachment>;
}) {
  const [st, setSt] = useState<Opened>({ k: 'idle' });
  const key = view ? keptKey(view.mode, view.me, them, file.ref) : '';
  // The file's bytes, once this tab holds them: the stamp line reads them, opened or not.
  const [held, setHeld] = useState<Attachment | undefined>(() => (key ? keptFile(key) : undefined));
  useEffect(() => {
    setHeld(key ? keptFile(key) : undefined);
    if (!key) return;
    return onKept((k) => k === key && setHeld(keptFile(k)));
  }, [key]);
  const box = useRef<HTMLDivElement>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const url = st.k === 'open' ? st.url : undefined;
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);

  /** The decrypted file: from this tab's memory if it has it, otherwise fetched, checked and decrypted. */
  const fetchFile = async (): Promise<Attachment> => {
    const had = key ? keptFile(key) : undefined;
    if (had) return had;
    const a = await (openWith ? openWith() : engine!.openAttachment(them, whose));
    if (key) keepFile(key, a);
    return a;
  };

  const show = (a: Attachment): boolean => {
    const u = URL.createObjectURL(new Blob([a.bytes.slice().buffer as ArrayBuffer], { type: FILE_KINDS[a.kind].mime }));
    if (!alive.current) {
      URL.revokeObjectURL(u);
      return false;
    }
    setHeld(a);
    setSt({ k: 'open', name: a.name, url: u, att: a });
    return true;
  };

  // A received file this tab already holds opens straight away when its card comes back: no Decrypt and "Encrypted for
  // the two of you." next to its decrypted name and stamp line, and nothing fetched (show() only makes an object URL,
  // which the effect above revokes). Your own file already reads right closed: its name and Open.
  const autoShown = useRef<Attachment | undefined>(undefined);
  useEffect(() => {
    if (!held || whose !== 'theirs' || st.k !== 'idle' || autoShown.current === held) return;
    autoShown.current = held;
    show(held);
    // Only when the held file changes.
  }, [held]);

  const open = async () => {
    if (!engine || st.k === 'opening') return;
    setSt({ k: 'opening' });
    try {
      if (!show(await fetchFile())) return;
      // The button that had focus is gone: hand it to the first link, so the keyboard isn't sent back to the top.
      requestAnimationFrame(() => box.current?.querySelector<HTMLAnchorElement>('.att-acts a')?.focus());
    } catch (x) {
      if (alive.current) setSt({ k: 'error', msg: x instanceof Error ? x.message : String(x) });
    }
  };

  /** For the stamp: the file's bytes, opening the card if it wasn't (focus stays where it is, in the stamp sheet). */
  const ensure = async (): Promise<Attachment> => {
    if (st.k === 'open') return st.att;
    const a = await fetchFile();
    if (st.k !== 'opening') show(a);
    return a;
  };

  // A received file's name is inside the sealed file: known once this tab holds its bytes.
  const shown = st.k === 'open' ? st.name : (held?.name ?? name ?? 'Attachment');
  // A received file's fine print. Where stamps are on, a stamp line can appear once it is decrypted: say so.
  const fine =
    whose !== 'theirs'
      ? undefined
      : st.k === 'open'
        ? 'Decrypted on this device.'
        : stampsOn(engine, view)
          ? 'Encrypted for the two of you. Decrypt to see if it’s stamped.'
          : 'Encrypted for the two of you.';
  return (
    <div className="att-sealed" ref={box}>
      <div className={`att${st.k === 'open' ? ' is-open' : ''}`}>
        <span className="att-main">
          <FileBadge kind={file.kind} />
          <span className="att-t">
            <MidName name={shown} className="att-name" />
            <span className="att-meta mono" data-seal>
              {describeFile(file)}
            </span>
          </span>
        </span>
        <span className="att-acts">
          {st.k === 'open' ? (
            <>
              {file.kind === 'pdf' && (
                <a className="btn sm" href={st.url} target="_blank" rel="noopener">
                  Open
                </a>
              )}
              <a className="btn sm ghost" href={st.url} download={st.name}>
                Download
              </a>
            </>
          ) : (
            <button type="button" className="btn sm" onClick={open} disabled={!engine || st.k === 'opening'} aria-label={st.k === 'opening' ? undefined : `${whose === 'mine' ? 'Open' : 'Decrypt'} ${name ?? 'the attachment'}`}>
              {st.k === 'opening' ? (
                <>
                  <span className="spin" /> {whose === 'mine' ? 'Opening…' : 'Decrypting…'}
                </>
              ) : whose === 'mine' ? (
                'Open'
              ) : (
                'Decrypt'
              )}
            </button>
          )}
        </span>
      </div>
      {st.k === 'error' && (
        <p className="fld-err" role="alert">
          {st.msg}
        </p>
      )}
      {view ? (
        <Stamp
          engine={engine}
          view={view}
          them={them}
          whose={whose}
          file={file}
          name={held?.name ?? (st.k === 'open' ? st.name : name !== 'Your file' ? name : undefined)}
          fine={fine}
          att={held}
          ensure={ensure}
        />
      ) : (
        fine && <p className="att-fine">{fine}</p>
      )}
    </div>
  );
}
