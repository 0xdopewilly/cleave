import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { PAGES, hrefOf } from './pages';
import { docsGo, lockScroll, slugify } from './route';
import { EASE_OUT } from '../lib/motion';

// ⌘K / Ctrl+K palette over page titles and their sections.

type Hit = { href: string; title: string; page: string; kind: 'page' | 'section'; hay: string };

const INDEX: Hit[] = PAGES.flatMap((p) => [
  { href: hrefOf(p), title: p.title, page: p.group, kind: 'page' as const, hay: `${p.title} ${p.summary} ${p.keywords ?? ''}`.toLowerCase() },
  ...p.sections.map((s) => ({ href: `${hrefOf(p)}#${slugify(s)}`, title: s, page: p.title, kind: 'section' as const, hay: `${s} ${p.title}`.toLowerCase() })),
]);

function rank(q: string): Hit[] {
  const t = q.trim().toLowerCase();
  if (!t) return INDEX.filter((h) => h.kind === 'page');
  const words = t.split(/\s+/);
  return INDEX.map((h) => {
    const title = h.title.toLowerCase();
    if (!words.every((w) => h.hay.includes(w))) return null;
    let score = 0;
    if (title.startsWith(t)) score += 4;
    else if (title.includes(t)) score += 2;
    if (h.kind === 'page') score += 1;
    return { h, score };
  })
    .filter((x): x is { h: Hit; score: number } => x !== null)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.h)
    .slice(0, 12);
}

export function Search({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const hits = useMemo(() => rank(q), [q]);

  useEffect(() => {
    lockScroll(open);
    if (open) {
      setQ('');
      setSel(0);
      window.setTimeout(() => input.current?.focus(), 30);
    }
    return () => {
      if (open) lockScroll(false);
    };
  }, [open]);
  useEffect(() => setSel(0), [q]);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${sel}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  const choose = (h: Hit | undefined) => {
    if (!h) return;
    onClose();
    docsGo(h.href);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="docs-search" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} onMouseDown={onClose}>
          <motion.div
            className="docs-search-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Search the docs"
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.985, transition: { duration: 0.15 } }}
            transition={{ duration: 0.32, ease: EASE_OUT }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="docs-search-field">
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden>
                <circle cx="7" cy="7" r="4.8" fill="none" stroke="currentColor" strokeWidth="1.5" />
                <path d="m10.6 10.6 3.4 3.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
              <input
                ref={input}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search the docs"
                spellCheck={false}
                autoComplete="off"
                aria-controls="docs-search-list"
                aria-activedescendant={hits[sel] ? `dsr-${sel}` : undefined}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setSel((s) => Math.min(hits.length - 1, s + 1));
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setSel((s) => Math.max(0, s - 1));
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    choose(hits[sel]);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    onClose();
                  }
                }}
              />
              <kbd className="kbd">Esc</kbd>
            </div>
            <ul className="docs-search-list" id="docs-search-list" role="listbox" ref={list} data-lenis-prevent>
              {hits.length === 0 && <li className="docs-search-empty">Nothing matches “{q}”.</li>}
              {hits.map((h, i) => (
                <li key={h.href} id={`dsr-${i}`} role="option" aria-selected={i === sel} data-i={i}>
                  <a
                    href={h.href}
                    className={`docs-search-hit${i === sel ? ' is-sel' : ''}`}
                    onMouseMove={() => setSel(i)}
                    onClick={(e) => {
                      e.preventDefault();
                      choose(h);
                    }}
                  >
                    {i === sel && <motion.span layoutId="docs-search-sel" className="docs-search-sel" transition={{ type: 'spring', stiffness: 600, damping: 45 }} />}
                    <span className={`docs-search-kind is-${h.kind}`} aria-hidden>
                      {h.kind === 'page' ? '¶' : '#'}
                    </span>
                    <span className="docs-search-text">
                      <span className="docs-search-title">{h.title}</span>
                      <span className="docs-search-page">{h.page}</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
            <div className="docs-search-foot label">
              <span>
                <kbd className="kbd">↑</kbd> <kbd className="kbd">↓</kbd> to move
              </span>
              <span>
                <kbd className="kbd">↵</kbd> to open
              </span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
