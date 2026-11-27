import { useId } from 'react';
import { ByteCount } from './bits';
import { bytes, NOTE_LIMITS, type Note } from './profileKit';

// A sealed note: what you'd say, and how to reach you, if it turns out to be mutual.
// Before a match it never leaves this device. After one, it goes on chain encrypted
// with a key only the two of you can work out.

export const NOTE_PRIVACY = 'It stays on this device. If they seal for you too, you can send it, encrypted so only the two of you can read it.';

export function NoteComposer({ value, onChange, to, autoFocus }: { value: Note; onChange: (n: Note) => void; to: string; autoFocus?: boolean }) {
  const id = useId();
  const t = bytes(value.text);
  const c = bytes(value.contact);
  return (
    <div className="nt-form">
      <label className={`fld${t > NOTE_LIMITS.text ? ' is-bad' : ''}`} htmlFor={`${id}-t`}>
        <span className="fld-top">
          <span className="fld-l">
            A note for <span data-seal>@{to}</span>
          </span>
          <ByteCount n={t} max={NOTE_LIMITS.text} />
        </span>
        <textarea
          id={`${id}-t`}
          className="fld-in fld-area"
          rows={3}
          value={value.text}
          onChange={(e) => onChange({ ...value, text: e.target.value })}
          placeholder="What you’d say if they want to talk too."
          autoFocus={autoFocus}
        />
      </label>
      <label className={`fld${c > NOTE_LIMITS.contact ? ' is-bad' : ''}`} htmlFor={`${id}-c`}>
        <span className="fld-top">
          <span className="fld-l">How to reach you</span>
          <ByteCount n={c} max={NOTE_LIMITS.contact} />
        </span>
        <input
          id={`${id}-c`}
          className="fld-in"
          value={value.contact}
          onChange={(e) => onChange({ ...value, contact: e.target.value })}
          placeholder="t.me/you, x.com/you or an email"
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
        />
      </label>
    </div>
  );
}

/** A saved note, read back. */
export function NoteView({ note, empty = 'No note.' }: { note?: Note; empty?: string }) {
  if (!note || (!note.text.trim() && !note.contact.trim())) return <p className="nt-empty">{empty}</p>;
  return (
    <div className="nt-view">
      {note.text.trim() && <p className="nt-text">{note.text}</p>}
      {note.contact.trim() && (
        <p className="nt-contact">
          <span className="label">Reach</span> <span className="mono">{note.contact}</span>
        </p>
      )}
    </div>
  );
}
