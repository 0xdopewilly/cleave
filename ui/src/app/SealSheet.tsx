import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { HoldToStamp } from './HoldToStamp';
import { Avatar, DemoTag, OpenToChips } from './bits';
import { EASE_OUT } from '../lib/motion';
import type { Attachment, DirectoryRow, Engine, SealResult, SealStage } from './engine/types';
import { TxStage } from './Since';
import { Sheet, SheetHead } from './Sheet';
import { NOTE_PRIVACY, NoteComposer } from './NoteComposer';
import { emptyNote, noteProblems, profileOf, type Note } from './profileKit';

type Phase = 'ready' | SealStage | 'done' | 'error';

const STAGES: { k: SealStage; t: string; d: string }[] = [
  { k: 'prove', t: 'Proving membership', d: 'You are in the tree. Which leaf stays private.' },
  { k: 'submit', t: 'Sealing the envelope', d: 'A one-time key only they can open.' },
  { k: 'filed', t: 'Filed', d: 'Two nullifiers spent. Your name is not in them.' },
  { k: 'sync', t: 'Checking for a fit', d: 'A match lands only if they sealed for you.' },
];

/** The envelope your newest seal put on the ledger, read back from the public feed once it is there. */
function sealedEnvelope(engine: Engine | null): string | undefined {
  const f = engine?.getView().feed.find((x) => x.mine && x.circuit === 'signal');
  return f?.bits.find((b) => b.label === 'envelope')?.hex;
}

const blank = (n: Note) => !n.text.trim() && !n.contact.trim();

export function SealSheet({
  target,
  engine,
  slotsLeft,
  onClose,
  onSeal,
  live,
}: {
  target: DirectoryRow | null;
  engine: Engine | null;
  slotsLeft: number;
  onClose: () => void;
  onSeal: (t: string, stage: (s: SealStage) => void) => Promise<SealResult>;
  /** Live only: what Lace and the proof server are doing right now. */
  live?: { stage?: string; since?: number };
}) {
  const [phase, setPhase] = useState<Phase>('ready');
  const [err, setErr] = useState('');
  const [note, setNote] = useState<Note>(emptyNote);
  const [file, setFile] = useState<Attachment | undefined>();
  const [fileErr, setFileErr] = useState('');
  const [noteOpen, setNoteOpen] = useState(false);
  // Keep the last target while the sheet animates out.
  const [shown, setShown] = useState<DirectoryRow | null>(target);
  // The real envelope, once your seal has made it. Before that there is nothing to show: it is made when you seal.
  const [envelope, setEnvelope] = useState<string | undefined>();
  // Live: one more sentence under "Sealed." (answers still to send, or the seal still confirming).
  const [followUp, setFollowUp] = useState<string | undefined>();
  const inTab = !live;

  useEffect(() => {
    if (!target) return;
    setShown(target);
    setPhase('ready');
    setErr('');
    setEnvelope(undefined);
    setFollowUp(undefined);
    const d = engine?.draftNote(target.handle);
    const f = engine?.draftFile(target.handle);
    setNote(d ?? emptyNote());
    setFile(f);
    setFileErr('');
    setNoteOpen(!!d || !!f);
    // Only when a new person is picked, not on every engine update.
  }, [target?.handle]);

  const t = target ?? shown;
  const stageIdx = STAGES.findIndex((s) => s.k === phase);
  const working = stageIdx >= 0;
  const noteBad = !blank(note) && noteProblems(note).length > 0;
  const hasNote = !blank(note) && !noteBad;

  const stamp = async () => {
    if (!target) return;
    // The note and its file never leave this device here: they are only saved, so they are ready if this turns mutual.
    if (engine) {
      engine.setDraftNote(target.handle, hasNote ? { text: note.text.trim(), contact: note.contact.trim() } : undefined);
      try {
        engine.setDraftFile(target.handle, file);
      } catch (e) {
        // Already checked when it was picked, so this is rare. Say why and let them seal without it.
        setFileErr(e instanceof Error ? e.message : String(e));
        setFile(undefined);
        setNoteOpen(true);
        return;
      }
    }
    try {
      const r = await onSeal(target.handle, (s) => {
        setPhase(s);
        if (s === 'filed' || s === 'sync') setEnvelope(sealedEnvelope(engine));
      });
      setEnvelope(sealedEnvelope(engine));
      // It resolved, so the seal happened: "Sealed.", with Live's follow-up under it when there is one.
      setFollowUp(r.followUp);
      if (r.mutualWith) onClose();
      else setPhase('done');
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setPhase('error');
    }
  };

  const profile = profileOf(t?.profile);

  return (
    <Sheet open={!!target} onClose={onClose} locked={working} label={t ? `Seal a half for @${t.handle}` : 'Seal a half'} className="seal-sheet">
      {t && (
        <>
          <SheetHead label="Seal one half" onClose={onClose} locked={working} />

          <div className="sheet-target">
            <Avatar handle={t.handle} size={48} />
            <div className="sheet-target-t">
              <h3 className="sheet-title">
                <span>
                  For <span data-seal>@{t.handle}</span>
                </span>
                <DemoTag handle={t.handle} />
              </h3>
              <p className="sheet-sub" data-seal>
                {profile.headline.trim() || 'No headline yet'}
              </p>
              <OpenToChips keys={profile.openTo} max={3} className="sheet-chips" />
            </div>
          </div>

          <div className="sheet-split">
            <div className="sheet-col">
              <span className="label">{inTab ? 'Goes on the in-tab ledger' : 'Goes on chain'}</span>
              <ul className="sheet-list mono">
                <li>
                  <span>envelope</span>
                  {envelope ? (
                    <span className="sheet-hash" title="Your seal's envelope, as the public ledger holds it">
                      {envelope}
                    </span>
                  ) : (
                    <span className="sheet-hash is-pending">made when you seal</span>
                  )}
                </li>
                <li>
                  <span>nullifiers</span>
                  <span>slot + pair</span>
                </li>
                <li>
                  <span>answers</span>
                  <span>4, padded</span>
                </li>
                <li>
                  <span>proof</span>
                  <span>membership</span>
                </li>
              </ul>
            </div>
            <div className="sheet-col is-private">
              <span className="label">Stays on this device</span>
              <ul className="sheet-list mono">
                <li>
                  <span>who</span>
                  <span data-seal>@{t.handle}</span>
                </li>
                <li>
                  <span>you</span>
                  <span>member key</span>
                </li>
                <li>
                  <span>one-time key</span>
                  <span>made for this seal</span>
                </li>
                <li>
                  <span>note</span>
                  <span>{[hasNote && 'written', file && file.kind.toUpperCase()].filter(Boolean).join(' + ') || 'none'}</span>
                </li>
              </ul>
            </div>
          </div>

          {phase === 'ready' && (
            <div className={`seal-note${noteOpen ? ' is-open' : ''}`}>
              <button type="button" className="seal-note-toggle" aria-expanded={noteOpen} onClick={() => setNoteOpen((o) => !o)}>
                <span className="seal-note-ico" aria-hidden>
                  <svg viewBox="0 0 16 16" width="14" height="14" fill="none">
                    <path d={noteOpen ? 'M4 8h8' : 'M8 4v8M4 8h8'} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                </span>
                <span className="seal-note-t">
                  <b>{noteOpen || hasNote || file ? 'Your note' : 'Add a note or a file'}</b>
                  <span>{noteOpen ? 'Sent only if it’s mutual' : hasNote || file ? `${hasNote && file ? 'Note and file' : file ? 'File' : 'Note'} ready. Sent only if it’s mutual.` : 'Optional. Sent only if it’s mutual.'}</span>
                </span>
              </button>
              <AnimatePresence initial={false}>
                {noteOpen && (
                  <motion.div className="seal-note-body" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.4, ease: EASE_OUT }}>
                    <div className="seal-note-in">
                      <NoteComposer
                        value={note}
                        onChange={setNote}
                        to={t.handle}
                        file={file}
                        onFile={(f) => {
                          setFile(f);
                          setFileErr('');
                        }}
                      />
                      {noteBad && <p className="fld-err">{noteProblems(note).join(' ')}</p>}
                      {fileErr && (
                        <p className="fld-err" role="alert">
                          {fileErr}
                        </p>
                      )}
                      <p className="seal-note-fine">{NOTE_PRIVACY}</p>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          <AnimatePresence mode="wait" initial={false}>
            {phase === 'ready' && (
              <motion.div key="ready" className="sheet-action" exit={{ opacity: 0, transition: { duration: 0.15 } }}>
                <HoldToStamp label={slotsLeft === 0 ? 'No halves left' : noteBad ? 'Shorten the note first' : 'Hold to seal'} onStamp={stamp} disabled={slotsLeft === 0 || noteBad} />
                <p className="sheet-note">
                  {slotsLeft === 0
                    ? 'All eight of your halves are sealed.'
                    : `It can’t be taken back. ${slotsLeft} of 8 halves left. If they never seal theirs, nothing ever happens.`}
                </p>
              </motion.div>
            )}
            {working && (
              <motion.ol key="stages" className="sheet-stages" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
                {STAGES.map((s, i) => {
                  const st = i < stageIdx ? 'is-done' : i === stageIdx ? 'is-now' : '';
                  return (
                    <li key={s.k} className={st}>
                      <span className="sheet-stage-n" aria-hidden>
                        {i < stageIdx ? (
                          <motion.svg viewBox="0 0 12 12" width="12" height="12" initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 600, damping: 22 }}>
                            <path d="M2.5 6.2 5 8.5l4.5-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                          </motion.svg>
                        ) : i === stageIdx ? (
                          <span className="spin" />
                        ) : (
                          <span className="mono">{i + 1}</span>
                        )}
                      </span>
                      <span>
                        <strong>{s.t}</strong>
                        <span className="sheet-stage-d">{s.d}</span>
                      </span>
                    </li>
                  );
                })}
                {live?.stage && (
                  <li className="sheet-live">
                    <TxStage stage={live.stage} since={live.since} />
                  </li>
                )}
              </motion.ol>
            )}
            {phase === 'done' && (
              // A rise, not a clip-path wipe: "Back to the room" can be pressed the moment it shows.
              <motion.div key="done" className="sheet-done" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: EASE_OUT }}>
                <p className="sheet-done-big">Sealed.</p>
                <p className="sheet-done-p">
                  {inTab ? 'Your half is on the in-tab ledger' : 'Your half is on the chain'} and nobody can read it. If <span data-seal>@{t.handle}</span> ever
                  seals theirs, you’ll both know at once. If not, this is where it ends, silently.
                  {hasNote && file ? ' Your note and file wait on this device until then.' : hasNote ? ' Your note waits on this device until then.' : file ? ' Your file waits on this device until then.' : ''}
                </p>
                {followUp && (
                  <p className="sheet-done-follow" role="status">
                    {followUp}
                  </p>
                )}
                <button className="btn solid" onClick={onClose}>
                  Back to the room
                </button>
              </motion.div>
            )}
            {phase === 'error' && (
              <motion.div key="err" className="sheet-done" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                <p className="sheet-done-big">Not sealed.</p>
                <p className="mono sheet-err">{err}</p>
                <button className="btn" onClick={onClose}>
                  Close
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </>
      )}
    </Sheet>
  );
}
