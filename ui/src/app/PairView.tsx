import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { EASE_OUT } from '../lib/motion';
import { CopyChip, HalfGlyph, ProfileCard } from './bits';
import { FileBadge, FileChip, NoteComposer } from './NoteComposer';
import { emptyNote, noteProblems, profileOf, type Note } from './profileKit';
import type { Attachment, Engine, EngineView, FileRef } from './engine/types';
import { FILE_KINDS, describeFile } from '../../../src/file-format';
import { TxStage } from './Since';

// Where a match leads: the two of you, side by side, and the notes you wrote each other.
// Notes go on chain encrypted with a key only this pair can work out, so this page is the
// only place they can ever be read. A note can carry a PDF or Word file: it is sealed and
// uploaded only when the note is sent, and opened (fetched, checked, decrypted) on this device.

const blank = (n?: Note) => !n || (!n.text.trim() && !n.contact.trim());

export function introText(me: string, them: string, room: string, note?: Note): string {
  const say = note?.text.trim();
  const reach = note?.contact.trim();
  return [`Hi @${them}, it’s @${me}. We matched on Cleave in ${room}.`, say || 'I’d like to talk.', reach ? `I’m at ${reach}.` : ''].filter(Boolean).join(' ');
}

export function PairView({ them, view, engine, room, onBack }: { them: string; view: EngineView; engine: Engine | null; room: string; onBack: () => void }) {
  const row = view.directory.find((d) => d.handle === them);
  const meRow = view.directory.find((d) => d.isYou);
  const pair = (view.pairs ?? []).find((p) => p.handle === them);
  const isMatch = view.matches.includes(them);
  const isLive = view.mode === 'live';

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
        {mine?.file && <SealedFile engine={engine} them={them} whose="mine" file={mine.file} name={sentFile?.name} />}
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
          <span data-seal>@{view.me}</span>
          <span className="pair-join" aria-hidden>
            <i />
            <b />
            <i />
          </span>
          <span data-seal className="is-them">
            @{them}
          </span>
        </h1>
      </header>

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
                {theirs.text.trim() && <blockquote className="pair-quote">{theirs.text}</blockquote>}
                {theirs.contact.trim() && (
                  <div className="pair-contact">
                    <span className="label">Reach them</span>
                    <CopyChip text={theirs.contact.trim()} label={`@${them}’s contact`} />
                  </div>
                )}
                {theirs.file && <SealedFile engine={engine} them={them} whose="theirs" file={theirs.file} />}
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

      <motion.section className="card pair-intro" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: EASE_OUT, delay: 0.16 }}>
        <div className="pair-intro-t">
          <span className="label">Say hello</span>
          <p className="pair-intro-p">{intro}</p>
        </div>
        <button className="btn solid sm" onClick={copyIntro}>
          {copied ? 'Copied' : 'Copy intro'}
        </button>
      </motion.section>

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
      {note!.text.trim() && <blockquote className="pair-quote">{note!.text}</blockquote>}
      {note!.contact.trim() && (
        <p className="pair-reach">
          <span className="label">Reach me</span> <span className="mono">{note!.contact}</span>
        </p>
      )}
    </div>
  );
}

type Opened = { k: 'idle' } | { k: 'opening' } | { k: 'open'; name: string; url: string } | { k: 'error'; msg: string };

/**
 * A sealed file on a sent note. Nothing is fetched until "Decrypt": then the engine fetches the blob,
 * checks it against the ref in the note, and decrypts it here. The Open and Download links that follow
 * are plain anchors the person clicks, so no popup blocker gets in the way.
 */
function SealedFile({ engine, them, whose, file, name }: { engine: Engine | null; them: string; whose: 'mine' | 'theirs'; file: FileRef; name?: string }) {
  const [st, setSt] = useState<Opened>({ k: 'idle' });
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

  const open = async () => {
    if (!engine || st.k === 'opening') return;
    setSt({ k: 'opening' });
    try {
      const a = await engine.openAttachment(them, whose);
      const u = URL.createObjectURL(new Blob([a.bytes.slice().buffer as ArrayBuffer], { type: FILE_KINDS[a.kind].mime }));
      if (!alive.current) return URL.revokeObjectURL(u);
      setSt({ k: 'open', name: a.name, url: u });
      // The button that had focus is gone: hand it to the first link, so the keyboard isn't sent back to the top.
      requestAnimationFrame(() => box.current?.querySelector<HTMLAnchorElement>('.att-acts a')?.focus());
    } catch (x) {
      if (alive.current) setSt({ k: 'error', msg: x instanceof Error ? x.message : String(x) });
    }
  };

  const shown = st.k === 'open' ? st.name : name ?? 'Attachment';
  return (
    <div className="att-sealed" ref={box}>
      <div className={`att${st.k === 'open' ? ' is-open' : ''}`}>
        <span className="att-main">
          <FileBadge kind={file.kind} />
          <span className="att-t">
            <b className="att-name" title={shown}>
              {shown}
            </b>
            <span className="att-meta mono">{describeFile(file)}</span>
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
            <button type="button" className="btn sm" onClick={open} disabled={!engine || st.k === 'opening'} aria-label={st.k === 'opening' ? undefined : `Decrypt ${name ?? 'the attachment'}`}>
              {st.k === 'opening' ? (
                <>
                  <span className="spin" /> Decrypting…
                </>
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
      {whose === 'theirs' && <p className="att-fine">{st.k === 'open' ? 'Decrypted on this device.' : 'Encrypted for the two of you.'}</p>}
    </div>
  );
}
