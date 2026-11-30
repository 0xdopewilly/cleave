import { useEffect, useId, useRef, useState } from 'react';
import { ByteCount } from './bits';
import { MidName } from './MidName';
import { bytes, NOTE_LIMITS, type Note } from './profileKit';
import { FILE_ACCEPT, FILE_MAX, attachmentProblems, mb, cleanName, describeFile, sniffKind, type Attachment, type FileKind } from '../../../src/file-format';

// A sealed note: what you'd say, and how to reach you, if it turns out to be mutual.
// Before a match it never leaves this device. After one, it goes on chain encrypted
// with a key only the two of you can work out. A PDF or Word file can go with it:
// it stays here too, and is sealed and uploaded only when the note is sent.

export const NOTE_PRIVACY = 'Your note and any file stay on this device. If they seal for you too, you can send them, encrypted so only the two of you can open them.';

export function NoteComposer({
  value,
  onChange,
  to,
  autoFocus,
  file,
  onFile,
}: {
  value: Note;
  onChange: (n: Note) => void;
  to: string;
  autoFocus?: boolean;
  /** The attached file. The row shows only when `onFile` is passed. */
  file?: Attachment;
  onFile?: (a: Attachment | undefined) => void;
}) {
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
      {onFile && <AttachField file={file} onFile={onFile} />}
    </div>
  );
}

/** A saved note, read back. */
export function NoteView({ note, file, empty = 'No note.' }: { note?: Note; file?: Attachment; empty?: string }) {
  const hasText = !!note && (!!note.text.trim() || !!note.contact.trim());
  if (!hasText && !file) return <p className="nt-empty">{empty}</p>;
  return (
    <div className="nt-view">
      {note?.text.trim() && <p className="nt-text">{note.text}</p>}
      {note?.contact.trim() && (
        <p className="nt-contact">
          <span className="label">Reach</span> <span className="mono">{note.contact}</span>
        </p>
      )}
      {file && <FileChip file={file} />}
    </div>
  );
}

// ---------- attachments ----------

/** Size in KiB, rounded up, as a note records it. */
export const kbOf = (n: number): number => Math.max(1, Math.ceil(n / 1024));

const BADGE: Record<FileKind, string> = { pdf: 'PDF', docx: 'DOCX' };

/** A small sheet of paper with the file's kind on it. */
export function FileBadge({ kind }: { kind: FileKind }) {
  return (
    <span className="att-badge" aria-hidden>
      <svg viewBox="0 0 30 36" width="30" height="36" fill="none">
        <path
          className="att-badge-sheet"
          d="M4.25.75H19.5l9.75 9.75v21.25a3.5 3.5 0 0 1-3.5 3.5H4.25a3.5 3.5 0 0 1-3.5-3.5V4.25a3.5 3.5 0 0 1 3.5-3.5Z"
        />
        <path className="att-badge-fold" d="M19.5.75V7.5a3 3 0 0 0 3 3h6.75" />
      </svg>
      <span className="att-badge-t">{BADGE[kind]}</span>
    </span>
  );
}

/** A file on this device: its kind, name and size, and a Remove button while it can still change. */
export function FileChip({ file, onRemove }: { file: Attachment; onRemove?: () => void }) {
  return (
    <div className="att">
      <span className="att-main">
        <FileBadge kind={file.kind} />
        <span className="att-t">
          <MidName name={file.name} className="att-name" />
          <span className="att-meta mono">{describeFile({ kind: file.kind, kb: kbOf(file.bytes.length) })}</span>
        </span>
      </span>
      {onRemove && (
        <button type="button" className="btn sm ghost att-x" onClick={onRemove} aria-label={`Remove ${file.name}`}>
          Remove
        </button>
      )}
    </div>
  );
}

export const hasFiles = (e: { dataTransfer: DataTransfer | null }): boolean => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');

/** Reads a picked or dropped file and checks it from its bytes, so a renamed file never gets attached. Throws a sentence a person can act on. */
export async function readAttachment(f: File): Promise<Attachment> {
  // Refuse big files before reading them into memory.
  if (f.size > FILE_MAX) throw new Error(`That file is ${mb(f.size)} MB. The limit is 2 MB.`);
  let b: Uint8Array;
  try {
    b = new Uint8Array(await f.arrayBuffer());
  } catch {
    throw new Error('That file couldn’t be read. Try picking it again.');
  }
  const problems = attachmentProblems(b);
  if (problems.length) throw new Error(problems.join(' '));
  const kind = sniffKind(b)!;
  return { name: cleanName(f.name, kind), kind, bytes: b };
}

/** Pick or drop one PDF or .docx. The bytes are checked here, so a renamed file never gets attached. */
function AttachField({ file, onFile }: { file?: Attachment; onFile: (a: Attachment | undefined) => void }) {
  const errId = useId();
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const pick = useRef<HTMLButtonElement>(null);
  const [err, setErr] = useState('');
  const [over, setOver] = useState(false);

  // A file dropped anywhere but the pick button (the chip included) would make the browser leave the app to show it.
  useEffect(() => {
    const guard = (e: DragEvent) => {
      if (!hasFiles(e) || pick.current?.contains(e.target as Node)) return;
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
    let a: Attachment;
    try {
      a = await readAttachment(f);
    } catch (e) {
      return setErr(e instanceof Error ? e.message : String(e));
    }
    onFile(a);
    requestAnimationFrame(() => box.current?.querySelector<HTMLButtonElement>('.att-x')?.focus());
  };

  return (
    <div className={`att-field${err ? ' is-bad' : ''}`} ref={box}>
      {file ? (
        <FileChip
          file={file}
          onRemove={() => {
            setErr('');
            onFile(undefined);
            requestAnimationFrame(() => pick.current?.focus());
          }}
        />
      ) : (
        <button
          ref={pick}
          type="button"
          className={`att-pick${over ? ' is-over' : ''}`}
          onClick={() => input.current?.click()}
          aria-describedby={err ? errId : undefined}
          onDragEnter={(e) => {
            if (!hasFiles(e)) return;
            e.preventDefault();
            setOver(true);
          }}
          onDragOver={(e) => {
            if (!hasFiles(e)) return;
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
            const fs = e.dataTransfer.files;
            if (fs.length > 1) return setErr('One file at a time.');
            void take(fs[0]);
          }}
        >
          <span className="att-ico" aria-hidden>
            <svg viewBox="0 0 16 16" width="15" height="15" fill="none">
              <path
                d="M14.3 7.4 8.2 13.5a4 4 0 0 1-5.7-5.7l6.1-6.1a2.67 2.67 0 0 1 3.8 3.8l-6.1 6.1a1.33 1.33 0 0 1-1.9-1.9l5.7-5.6"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span className="att-pick-t">
            <b>{over ? 'Drop to attach' : 'Attach a resume or one-pager'}</b>
            <span>PDF or Word · up to 2 MB</span>
          </span>
        </button>
      )}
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
      {err && (
        <p id={errId} className="fld-err" role="alert">
          {err}
        </p>
      )}
    </div>
  );
}
