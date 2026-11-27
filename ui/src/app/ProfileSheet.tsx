import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { EASE_OUT } from '../lib/motion';
import { Arrow } from '../components/Brand';
import { HalfGlyph, ProfileCard } from './bits';
import { Sheet, SheetHead } from './Sheet';
import { NOTE_PRIVACY, NoteComposer, NoteView } from './NoteComposer';
import { emptyNote, noteProblems, profileOf, type Note } from './profileKit';
import type { DirectoryRow, Engine } from './engine/types';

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
  const [editing, setEditing] = useState<Note | null>(null);
  const problems = editing ? noteProblems(editing) : [];
  const editEmpty = !!editing && !editing.text.trim() && !editing.contact.trim();

  const saveNote = () => {
    if (!engine || !editing) return;
    const next = editEmpty ? undefined : { text: editing.text.trim(), contact: editing.contact.trim() };
    engine.setDraftNote(r.handle, next);
    setDraft(next);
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
                <NoteComposer value={editing} onChange={setEditing} to={r.handle} autoFocus />
                {!editEmpty && problems.length > 0 && <p className="fld-err">{problems.join(' ')}</p>}
                <div className="row-acts">
                  <button className="btn solid sm" onClick={saveNote} disabled={!editEmpty && problems.length > 0}>
                    {editEmpty && draft ? 'Remove note' : 'Save note'}
                  </button>
                  <button className="btn sm ghost" onClick={() => setEditing(null)}>
                    Cancel
                  </button>
                </div>
              </motion.div>
            ) : (
              <motion.div key="v" className="psheet-note-view" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.25, ease: EASE_OUT }}>
                <NoteView note={draft} empty="No note yet. Write what you’d say if it turns out to be mutual." />
                <button className="btn sm" onClick={() => setEditing(draft ?? emptyNote())} disabled={!engine}>
                  {draft ? 'Edit note' : 'Add a note'}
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
