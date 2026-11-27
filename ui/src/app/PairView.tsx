import { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { EASE_OUT } from '../lib/motion';
import { CopyChip, HalfGlyph, ProfileCard } from './bits';
import { NoteComposer } from './NoteComposer';
import { emptyNote, noteProblems, profileOf, type Note } from './profileKit';
import type { Engine, EngineView } from './engine/types';
import { TxStage } from './Since';

// Where a match leads: the two of you, side by side, and the notes you wrote each other.
// Notes go on chain encrypted with a key only this pair can work out, so this page is the
// only place they can ever be read.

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
  const [editing, setEditing] = useState<Note | null>(() => (engine?.draftNote(them) ? null : emptyNote()));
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
    setDraft(d);
    setEditing((e) => e ?? (d ? null : emptyNote()));
  }, [engine, them]);

  const sent = !!pair?.mineSent || !!notes?.mine;
  const mine = notes?.mine ?? (sent ? draft : undefined);
  const theirs = notes?.theirs;
  const editBad = !!editing && !blank(editing) && noteProblems(editing).length > 0;
  const txBusy = isLive && !!view.live?.txInFlight;

  const send = async (note?: Note) => {
    if (!engine || sending) return;
    setErr('');
    setSending(true);
    try {
      if (note) {
        const clean = { text: note.text.trim(), contact: note.contact.trim() };
        engine.setDraftNote(them, clean);
        setDraft(clean);
        await engine.leaveNote(them, clean);
      } else {
        await engine.leaveNote(them);
      }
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
    engine.setDraftNote(them, next);
    setDraft(next);
    setEditing(next ? null : emptyNote());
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
        <Quote note={mine} empty="Sent. This device no longer has a copy of the text." />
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
        <NoteComposer value={editing} onChange={setEditing} to={them} />
        {editBad && <p className="fld-err">{noteProblems(editing).join(' ')}</p>}
        <div className="row-acts">
          <button className="btn solid sm" onClick={() => send(editing)} disabled={blank(editing) || editBad || sending || txBusy || !engine}>
            {sending ? (
              <>
                <span className="spin" /> Sending…
              </>
            ) : (
              'Send my note'
            )}
          </button>
          {draft ? (
            <button className="btn sm ghost" onClick={() => setEditing(null)} disabled={sending}>
              Cancel
            </button>
          ) : (
            <button className="btn sm ghost" onClick={saveDraft} disabled={blank(editing) || editBad || sending}>
              Save for later
            </button>
          )}
        </div>
      </>
    );
  } else {
    yours = (
      <>
        <Quote note={draft} empty="No note yet." />
        <p className="pair-draft label">Draft · only on this device</p>
        <div className="row-acts">
          <button className="btn solid sm" onClick={() => send()} disabled={sending || txBusy || !engine}>
            {sending ? (
              <>
                <span className="spin" /> Sending…
              </>
            ) : (
              'Send my note'
            )}
          </button>
          <button className="btn sm ghost" onClick={() => setEditing(draft ?? emptyNote())} disabled={sending}>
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
        find.{isLive ? ' Sending is one Lace transaction.' : ''}
      </p>
    </div>
  );
}

function Quote({ note, empty }: { note?: Note; empty: string }) {
  if (blank(note)) return <p className="pair-wait">{empty}</p>;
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
