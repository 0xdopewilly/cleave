import { useEffect, useMemo, useState } from 'react';
import { HalfGlyph } from './bits';
import { fold, matchesWords, OPEN_TO, openToLabel, profileOf, queryWords, type OpenTo } from './profileKit';
import type { DirectoryRow } from './engine/types';

// Finding people in the room: a search field, "open to" chips and a "Sealed by you" filter above the
// Members table. Everything is matched on this device, over the directory already on screen. Nothing
// is sent anywhere: a search is not a transaction, and the room never learns what you looked for.

export interface DirFilter {
  query: string;
  tags: OpenTo[];
  mine: boolean;
}

export const NO_FILTER: DirFilter = { query: '', tags: [], mine: false };

/** Counts as people write them: 1,024. */
export const n = (x: number): string => x.toLocaleString('en-US');

/** What a search looks at for one member, folded once. */
export interface Entry {
  /** Handle, headline, about and open-to (key and label). */
  all: string;
  /** The same minus the about line: what the row already shows. */
  shown: string;
  /** The about line folded, and for each folded character the index of the original character it came from. */
  about: string;
  at: number[];
}

// Engines rebuild every row on each update, so entries are cached by what they are made of, not by row.
const entries = new Map<string, Entry>();
function entryOf(handle: string, p: ReturnType<typeof profileOf>): Entry {
  const key = `${handle}\u0000${p.headline}\u0000${p.about}\u0000${p.openTo.join(',')}`;
  const hit = entries.get(key);
  if (hit) return hit;
  const shown = fold([handle, p.headline, ...p.openTo, ...p.openTo.map((k) => openToLabel(k))].join('\n'));
  let about = '';
  const at: number[] = [];
  for (let i = 0; i < p.about.length; i++) {
    const f = fold(p.about[i]!);
    about += f;
    for (let k = 0; k < f.length; k++) at.push(i);
  }
  const e: Entry = { all: `${shown}\n${about}`, shown, about, at };
  if (entries.size > 8192) entries.clear();
  entries.set(key, e);
  return e;
}

/** The rows a filter keeps, plus what the toolbar needs to draw itself. */
export function useDirFilter(people: DirectoryRow[], f: DirFilter) {
  const index = useMemo(() => new Map(people.map((r) => [r.handle, entryOf(r.handle, profileOf(r.profile))])), [people]);
  // Only the "open to" values someone in the room has, in the usual order, with how many have each.
  const options = useMemo(() => {
    const count = new Map<OpenTo, number>();
    for (const r of people) for (const k of profileOf(r.profile).openTo) count.set(k, (count.get(k) ?? 0) + 1);
    return OPEN_TO.map((o) => ({ key: o.key, label: o.label, n: count.get(o.key) ?? 0 })).filter((o) => o.n > 0);
  }, [people]);
  const words = useMemo(() => queryWords(f.query), [f.query]);
  // A chip whose value left the room (another mode, another seat) stops filtering.
  const tags = f.tags.filter((t) => options.some((o) => o.key === t));
  const active = words.length > 0 || tags.length > 0 || f.mine;
  const tagKey = tags.join(',');
  const rows = useMemo(
    () =>
      active
        ? people.filter(
            (r) =>
              (!f.mine || r.youSealed || r.mutual) &&
              (!tags.length || profileOf(r.profile).openTo.some((k) => tags.includes(k))) &&
              matchesWords(r.handle, index.get(r.handle)?.all ?? '', words),
          )
        : people,
    // tags is rebuilt each render; tagKey says when it changed.
    [people, index, words, tagKey, f.mine, active],
  );
  const mineCount = useMemo(() => people.filter((r) => r.youSealed || r.mutual).length, [people]);
  return { rows, options, tags, active, words, mineCount, index };
}

/**
 * When a search word is found only in a member's about line (which the row doesn't show), the bit of it that
 * matched, so the row can say why it is there. Folded positions are mapped back to the original text.
 */
export function aboutHit(about: string, e: Entry | undefined, words: readonly string[]): { pre: string; hit: string; post: string } | null {
  if (!words.length || !e) return null;
  const word = words.find((w) => !w.startsWith('@') && !e.shown.includes(w));
  if (!word) return null;
  const j = e.about.indexOf(word);
  if (j < 0) return null;
  const start = e.at[j]!;
  const end = (e.at[j + word.length - 1] ?? start) + 1;
  // About 28 characters either side, cut at a space.
  let a = Math.max(0, start - 28);
  if (a > 0) a = about.indexOf(' ', a) + 1 || a;
  let b = Math.min(about.length, end + 40);
  if (b < about.length) b = about.lastIndexOf(' ', b) > end ? about.lastIndexOf(' ', b) : b;
  return { pre: (a > 0 ? '…' : '') + about.slice(a, start), hit: about.slice(start, end), post: about.slice(end, b) + (b < about.length ? '…' : '') };
}

/** A value that settles `ms` after the last change. */
export function useSettled<T>(v: T, ms = 350): T {
  const [s, setS] = useState(v);
  useEffect(() => {
    const t = window.setTimeout(() => setS(v), ms);
    return () => window.clearTimeout(t);
  }, [v, ms]);
  return s;
}

/** "Hiring or Investing", "Hiring, Raising or Investing". */
const orList = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}`);

export function DirTools({
  filter,
  onChange,
  options,
  tags,
  mineCount,
  showMine,
  shown,
  total,
  active,
  inputRef,
  hint,
}: {
  filter: DirFilter;
  onChange: (f: DirFilter) => void;
  options: { key: OpenTo; label: string; n: number }[];
  tags: OpenTo[];
  mineCount: number;
  /** "Sealed by you" is offered to a seated member who has sealed for someone (or has it on). */
  showMine: boolean;
  shown: number;
  total: number;
  active: boolean;
  inputRef: React.RefObject<HTMLInputElement | null>;
  /** Show the "/" key hint (a keyboard is likely). */
  hint: boolean;
}) {
  const set = (p: Partial<DirFilter>) => onChange({ ...filter, ...p });
  const toggle = (k: OpenTo) => set({ tags: tags.includes(k) ? tags.filter((t) => t !== k) : [...tags, k] });
  const q = filter.query.trim();

  // The count says how the chips combine: any of them, not all.
  const parts: string[] = [];
  if (q) parts.push(`matching “${q}”`);
  if (tags.length) parts.push(`open to ${orList(tags.map((t) => openToLabel(t)))}`);
  if (filter.mine) parts.push('sealed by you');
  // Screen readers hear the result once typing settles, not once per key, and without the button.
  const said = useSettled(active ? `${n(shown)} of ${n(total)} members${parts.length ? ', ' + parts.join(', ') : ''}.` : '', 500);

  return (
    <div className="dir-tools">
      <div className="dir-search-row">
        <div className={`dir-search${filter.query ? ' has-q' : ''}`}>
          <svg className="dir-search-ico" viewBox="0 0 16 16" width="15" height="15" fill="none" aria-hidden>
            <circle cx="7" cy="7" r="4.6" stroke="currentColor" strokeWidth="1.5" />
            <path d="m10.6 10.6 3.2 3.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <input
            ref={inputRef}
            type="search"
            className="dir-search-in"
            value={filter.query}
            onChange={(e) => set({ query: e.target.value.slice(0, 80) })}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return;
              // Escape clears; on an empty field it lets go of the focus.
              e.preventDefault();
              if (filter.query) set({ query: '' });
              else e.currentTarget.blur();
            }}
            placeholder="Search members"
            aria-label="Search members by handle, headline, about or what they’re open to"
            aria-keyshortcuts="/"
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            enterKeyHint="search"
          />
          {filter.query ? (
            <button
              type="button"
              className="dir-search-x"
              aria-label="Clear the search"
              onClick={() => {
                set({ query: '' });
                inputRef.current?.focus();
              }}
            >
              <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden>
                <path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </button>
          ) : (
            hint && (
              <kbd className="dir-search-kbd mono" aria-hidden>
                /
              </kbd>
            )
          )}
        </div>
        {/* Yours, not an "open to" value: it sits by the search, not among the chips. */}
        {showMine && (
          <button
            type="button"
            className={`dir-mine${filter.mine ? ' is-on' : ''}`}
            aria-pressed={filter.mine}
            aria-label={`Sealed by you, ${mineCount}`}
            onClick={() => set({ mine: !filter.mine })}
          >
            <HalfGlyph state="half" />
            <span>
              Sealed<span className="dir-mine-long"> by you</span>
            </span>
            <span className="dir-chip-n mono" data-seal>
              {mineCount}
            </span>
          </button>
        )}
      </div>

      {options.length > 0 && (
        <div className="dir-chips" role="group" aria-label="Open to">
          <span className="dir-chips-l label" aria-hidden>
            Open to
          </span>
          <div className="dir-chips-set">
            {options.map((o) => {
              const on = tags.includes(o.key);
              return (
                <button
                  key={o.key}
                  type="button"
                  className={`dir-chip${on ? ' is-on' : ''}`}
                  aria-pressed={on}
                  aria-label={`Open to ${o.label}, ${o.n}`}
                  onClick={() => toggle(o.key)}
                >
                  {o.label}
                  <span className="dir-chip-n mono" aria-hidden>
                    {n(o.n)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <p className={`dir-sum${active ? ' is-on' : ''}`}>
        {active && (
          <>
            <span className="dir-count mono" aria-hidden>
              {n(shown)} of {n(total)}
            </span>
            <span className="dir-sum-t" aria-hidden>
              {parts.join(' · ')}
            </span>
            <button type="button" className="dir-sum-x" onClick={() => onChange(NO_FILTER)}>
              Clear all
            </button>
          </>
        )}
      </p>
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {said}
      </span>
    </div>
  );
}
