// Attachments, the plain parts: which files are allowed, how big, how a file is
// recognised from its bytes (never its name), and the size rule the file host
// enforces. No contract code here, so the app shell can use it on first paint
// and the file host can mirror it.
// SPDX-License-Identifier: Apache-2.0
//
// Browser-safe: no node:* imports.

/** The largest file you can attach: a resume or a one-pager, not a portfolio. */
export const FILE_MAX = 2 * 1024 * 1024;
/** Sealed files are padded to a multiple of this, so the host learns only a coarse size. */
export const FILE_BUCKET = 128 * 1024;
/** 12-byte IV plus 16-byte GCM tag around the padded plaintext. */
export const FILE_OVERHEAD = 12 + 16;
/** The longest file name kept, in UTF-8 bytes. */
export const NAME_MAX = 80;
/** Header: version, kind, name length, name, 4-byte size. */
export const FILE_HEADER_MAX = 3 + NAME_MAX + 4;
/** The most buckets a sealed file can take: the largest file plus its header, rounded up. */
export const FILE_MAX_BUCKETS = Math.ceil((FILE_MAX + FILE_HEADER_MAX) / FILE_BUCKET);
/** A file's address: the first 16 bytes of SHA-256 over the sealed blob. */
export const REF_BYTES = 16;

export const FILE_KINDS = {
  pdf: { code: 1, mime: 'application/pdf', ext: '.pdf', label: 'PDF' },
  docx: { code: 2, mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: '.docx', label: 'Word' },
} as const;
export type FileKind = keyof typeof FILE_KINDS;
/** For a file picker's `accept`. The bytes are still checked: a renamed file is refused. */
export const FILE_ACCEPT = '.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export const kindOfCode = (code: number): FileKind | undefined =>
  (Object.keys(FILE_KINDS) as FileKind[]).find((k) => FILE_KINDS[k].code === code);

/** A file ready to seal, or just opened: its cleaned name, its kind (from its bytes) and its bytes. */
export interface Attachment {
  name: string;
  kind: FileKind;
  bytes: Uint8Array;
}

/** What a note says about its attachment. It travels inside the note, so only the pair ever sees it. */
export interface FileRef {
  /** 32 hex characters: where the sealed file is, and the check that it wasn't swapped. */
  ref: string;
  kind: FileKind;
  /** Size of the original file in KiB, rounded up, for "PDF · 312 KB" before opening. */
  kb: number;
}

const enc = new TextEncoder();

function startsWith(b: Uint8Array, s: string): boolean {
  if (b.length < s.length) return false;
  for (let i = 0; i < s.length; i++) if (b[i] !== s.charCodeAt(i)) return false;
  return true;
}

/** Whether ASCII `s` occurs anywhere in `b`. Used to read ZIP entry names, which are stored uncompressed. */
export function includesAscii(b: Uint8Array, s: string): boolean {
  const first = s.charCodeAt(0);
  outer: for (let i = b.indexOf(first); i !== -1 && i <= b.length - s.length; i = b.indexOf(first, i + 1)) {
    for (let j = 1; j < s.length; j++) if (b[i + j] !== s.charCodeAt(j)) continue outer;
    return true;
  }
  return false;
}

/** The file's kind from its bytes: a PDF header, or a ZIP holding a Word document. Anything else is undefined. */
export function sniffKind(b: Uint8Array): FileKind | undefined {
  if (startsWith(b, '%PDF-')) return 'pdf';
  if (
    b.length >= 4 &&
    b[0] === 0x50 &&
    b[1] === 0x4b &&
    b[2] === 0x03 &&
    b[3] === 0x04 &&
    includesAscii(b, '[Content_Types].xml') &&
    includesAscii(b, 'word/document.xml')
  )
    return 'docx';
  return undefined;
}

/**
 * A Word file that carries macros (a renamed .docm): a VBA part (Word names it vbaProject.bin, and its
 * content type and relationship say "vbaProject" whatever the part is called) or a macro-enabled main part.
 * ZIP entry names and [Content_Types].xml are usually stored readable, but the latter can be deflated,
 * so this is a filter, not a proof: THREAT-MODEL.md says to treat any file from a match as untrusted.
 */
export const hasMacros = (b: Uint8Array): boolean => includesAscii(b, 'vbaProject') || includesAscii(b, 'macroEnabled');

/** Megabytes to one decimal, rounded up, so a file just over the limit never reads "2.0 MB". */
export const mb = (n: number): string => (Math.ceil((n / 1024 / 1024) * 10) / 10).toFixed(1);

/** Problems with a file someone picked, as sentences they can act on. Empty when it can be attached. */
export function attachmentProblems(b: Uint8Array): string[] {
  if (b.length === 0) return ['That file is empty.'];
  if (b.length > FILE_MAX) return [`That file is ${mb(b.length)} MB. The limit is 2 MB.`];
  const kind = sniffKind(b);
  if (!kind) return ['Only PDF and Word (.docx) files can be attached.'];
  if (kind === 'docx' && hasMacros(b)) return ['Word files with macros can’t be attached. Save it as a plain .docx or a PDF.'];
  return [];
}

/** A safe display name: no path, no control or reserved characters, at most NAME_MAX bytes, with the right extension. */
export function cleanName(name: string, kind: FileKind): string {
  const ext = FILE_KINDS[kind].ext;
  let base = (name.split(/[\\/]/).pop() ?? '')
    // eslint-disable-next-line no-control-regex
    // Control characters, characters Windows refuses, and invisible or direction-changing marks.
    .replace(/[\u0000-\u001f\u007f-\u009f<>:"|?*\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, '')
    .trim();
  if (base.toLowerCase().endsWith(ext)) base = base.slice(0, -ext.length).trim();
  base = base.replace(/^\.+/, '');
  const room = NAME_MAX - ext.length;
  let out = '';
  for (const ch of base) {
    if (enc.encode(out + ch).length > room) break;
    out += ch;
  }
  return `${out || 'attachment'}${ext}`;
}

/** The size rule the host enforces: IV and tag around a whole number of buckets, at most FILE_MAX_BUCKETS. */
export function validBlobLength(n: number): boolean {
  const body = n - FILE_OVERHEAD;
  return body > 0 && body % FILE_BUCKET === 0 && body / FILE_BUCKET <= FILE_MAX_BUCKETS;
}

/** "PDF · 312 KB". */
export const describeFile = (f: Pick<FileRef, 'kind' | 'kb'>): string =>
  `${FILE_KINDS[f.kind].label} · ${f.kb >= 1024 ? `${(f.kb / 1024).toFixed(1)} MB` : `${f.kb} KB`}`;

export const isRefHex = (s: string): boolean => new RegExp(`^[0-9a-f]{${REF_BYTES * 2}}$`).test(s);

