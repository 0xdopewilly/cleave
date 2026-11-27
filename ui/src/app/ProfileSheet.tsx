import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { EASE_OUT } from '../lib/motion';
import { Arrow } from '../components/Brand';
import { HalfGlyph, ProfileCard } from './bits';
import { Sheet, SheetHead } from './Sheet';
import { NOTE_PRIVACY, NoteComposer, NoteView } from './NoteComposer';
import { emptyNote, noteProblems, profileOf, type Note } from './profileKit';
import type { Attachment, DirectoryRow, Engine } from './engine/types';

// A member's public profile, opened from their row. It shows what they chose to publish and
// what this device knows about your own seal for them. It never shows, or hints at, whether
// they sealed for you: that is the one thing the room is built not to tell.

export function ProfileSheet({
  row,
  engine,
  joined,
  slotsLeft,
  busy,
  onClose,
  onSeal,
  onOpenPair,
  onEditMe,
}: {
  row: DirectoryRow | null;
  engine: Engine | null;
  joined: boolean;
  slotsLeft: number;
  busy: boolean;
  onClose: () => void;
  onSeal: (r: DirectoryRow) => void;
  onOpenPair: (handle: string) => void;
  onEditMe: () => void;
}) {
  // Keep the last row while the sheet animates out.
  const [shown, setShown] = useState<DirectoryRow | null>(row);
  useEffect(() => {
    if (row) setShown(row);
  }, [row]);
  const r = row ?? shown;

  return (
    <Sheet open={!!row} onClose={onClose} label={r ? `@${r.handle}’s profile` : 'Profile'} variant="drawer" className="psheet">
      {r && <Body key={r.handle} r={r} engine={engine} joined={joined} slotsLeft={slotsLeft} busy={busy} onClose={onClose} onSeal={onSeal} onOpenPair={onOpenPair} onEditMe={onEditMe} />}
    </Sheet>
  );
}

function Body({
  r,
  engine,
  joined,
  slotsLeft,
  busy,
  onClose,
  onSeal,
  onOpenPair,
  onEditMe,
}: {
  r: DirectoryRow;
  engine: Engine | null;
  joined: boolean;
  slotsLeft: number;
  busy: boolean;
  onClose: () => void;
  onSeal: (r: DirectoryRow) => void;
  onOpenPair: (handle: string) => void;
  onEditMe: () => void;
}) {
  const profile = profileOf(r.profile);
  const sealedOnly = r.youSealed && !r.mutual;
  const [draft, setDraft] = useState<Note | undefined>(() => engine?.draftNote(r.handle));
  const [draftFile, setDraftFile] = useState<Attachment | undefined>(() => engine?.draftFile(r.handle));
  const [editing, setEditing] = useState<Note | null>(null);
  const [editFile, setEditFile] = useState<Attachment | undefined>();
  const [fileErr, setFileErr] = useState('');
  const textEmpty = !!editing && !editing.text.trim() && !editing.contact.trim();
  const editEmpty = textEmpty && !editFile;
  // A file-only note is fine, so the "write something" rule applies only to text that was written.
  const problems = editing && !textEmpty ? noteProblems(editing) : [];
  const hasDraft = !!draft || !!draftFile;

  const startEdit = () => {
    setEditing(draft ?? emptyNote());
    setEditFile(draftFile);
    setFileErr('');
  };

  const saveNote = () => {
    if (!engine || !editing) return;
    const next = textEmpty ? undefined : { text: editing.text.trim(), contact: editing.contact.trim() };
    try {
      engine.setDraftFile(r.handle, editFile);
    } catch (e) {
      setFileErr(e instanceof Error ? e.message : String(e));
      return;
    }
    engine.setDraftNote(r.handle, next);
    setDraft(next);
    setDraftFile(editFile);
    setEditing(null);
  };

  return (
    <>
      <SheetHead label={r.isYou ? 'Your profile' : 'Member'} onClose={onClose} />

      <ProfileCard handle={r.handle} profile={profile} fp={r.fp} you={r.isYou} mutual={r.mutual} />

      {(r.mutual || sealedOnly) && (
        <p className={`psheet-status${r.mutual ? ' is-mutual' : ''}`}>
          <HalfGlyph state={r.mutual ? 'mutual' : 'half'} />
          {r.mutual ? 'It’s mutual. Only the two of you can see it.' : 'You sealed a half. Only this device knows.'}
        </p>
      )}

      {sealedOnly && (
        <section className="psheet-note" aria-label="Your note">
          <div className="card-head">
            <span className="label">Your note</span>
            <span className="label dim">on this device</span>
          </div>
          <AnimatePresence mode="wait" initial={false}>
            {editing ? (
              <motion.div key="e" className="psheet-note-edit" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.25, ease: EASE_OUT }}>
                <NoteComposer
                  value={editing}
                  onChange={setEditing}
                  to={r.handle}
                  autoFocus
                  file={editFile}
                  onFile={(f) => {
                    setEditFile(f);
                    setFileErr('');
                  }}
                />
                {problems.length > 0 && <p className="fld-err">{problems.join(' ')}</p>}
                {fileErr && (
                  <p className="fld-err" role="alert">
                    {fileErr}
                  </p>
                )}
                <div className="row-acts">
                  <button className="btn solid sm" onClick={saveNote} disabled={problems.length > 0}>
                    {editEmpty && hasDraft ? 'Remove note' : 'Save note'}
                  </button>
                  <button className="btn sm ghost" onClick={() => setEditing(null)}>
                    Cancel
                  </button>
                </div>
              </motion.div>
            ) : (
              <motion.div key="v" className="psheet-note-view" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.25, ease: EASE_OUT }}>
                <NoteView note={draft} file={draftFile} empty="No note yet. Write what you’d say if it turns out to be mutual." />
                <button className="btn sm" onClick={startEdit} disabled={!engine}>
                  {hasDraft ? 'Edit note' : 'Add a note'}
                </button>
              </motion.div>
            )}
          </AnimatePresence>
          <p className="psheet-fine">{NOTE_PRIVACY}</p>
        </section>
      )}

      <div className="psheet-acts">
        {r.isYou ? (
          <button className="btn solid" onClick={onEditMe}>
            Edit your profile <Arrow />
          </button>
        ) : r.mutual ? (
          <button className="btn accent" onClick={() => onOpenPair(r.handle)}>
            Open your notes <Arrow />
          </button>
        ) : !r.youSealed && joined ? (
          <>
            <button className="btn solid" onClick={() => onSeal(r)} disabled={busy || slotsLeft === 0}>
              Seal a half <Arrow />
            </button>
            <span className="psheet-left mono">{slotsLeft === 0 ? 'No halves left' : `${slotsLeft} of 8 left`}</span>
          </>
        ) : null}
      </div>

      <p className="psheet-quiet">
        <svg viewBox="0 0 16 16" width="13" height="13" fill="none" aria-hidden>
          <rect x="3" y="7" width="10" height="7" rx="2" stroke="currentColor" strokeWidth="1.4" />
          <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" stroke="currentColor" strokeWidth="1.4" />
        </svg>
        Profiles are public. Your seals are not.
      </p>
    </>
  );
}
