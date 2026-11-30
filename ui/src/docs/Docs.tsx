import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { usePath } from '../lib/router';
import { EASE_OUT } from '../lib/motion';
import { GROUPS, PAGES, hrefOf, type DocPage } from './pages';
import { Search } from './Search';
import { docsGo, lockScroll } from './route';
import { scrollToHash } from '../components/Nav';
import './docs.css';

/** The docs are written in pages.tsx, so that is the file to edit. */
const EDIT = 'https://github.com/0xdopewilly/cleave/blob/main/ui/src/docs/pages.tsx';
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

function SideNav({ current, onPick, idPrefix, label }: { current: DocPage | undefined; onPick?: () => void; idPrefix: string; label: string }) {
  return (
    <LayoutGroup id={idPrefix}>
      <nav className="docs-sidenav" aria-label={label}>
        {GROUPS.map((g) => (
          <div key={g} className="docs-group">
            <p className="docs-group-title label">{g}</p>
            <ul>
              {PAGES.filter((p) => p.group === g).map((p) => {
                const on = p === current;
                return (
                  <li key={p.slug}>
                    <a
                      href={hrefOf(p)}
                      className={`docs-side-link${on ? ' is-on' : ''}`}
                      aria-current={on ? 'page' : undefined}
                      onClick={(e) => {
                        e.preventDefault();
                        onPick?.();
                        docsGo(hrefOf(p));
                      }}
                    >
                      {on && <motion.span layoutId="docs-side-on" className="docs-side-on" transition={{ type: 'spring', stiffness: 520, damping: 42, mass: 0.7 }} />}
                      <span className="docs-side-text">{p.title}</span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    </LayoutGroup>
  );
}

/** The "On this page" rail. Reads the article's h2s and tracks the one being read. */
function Toc({ slug }: { slug: string }) {
  const [heads, setHeads] = useState<{ id: string; text: string }[]>([]);
  const [active, setActive] = useState<string>('');

  useEffect(() => {
    const els = Array.from(document.querySelectorAll<HTMLHeadingElement>('.docs-article h2[id]'));
    setHeads(
      els.map((h) => ({
        id: h.id,
        text: Array.from(h.childNodes)
          .filter((n) => !(n instanceof HTMLElement && n.classList.contains('doc-anchor')))
          .map((n) => n.textContent ?? '')
          .join(''),
      })),
    );
    if (!els.length) return;

    // Re-measure only when a heading crosses the reading band, not on every scroll frame.
    let raf = 0;
    const pick = () => {
      raf = 0;
      const line = 140;
      let cur = els[0].id;
      for (const el of els) {
        if (el.getBoundingClientRect().top <= line) cur = el.id;
        else break;
      }
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) cur = els[els.length - 1].id;
      setActive(cur);
    };
    const queue = () => {
      if (!raf) raf = requestAnimationFrame(pick);
    };
    const io = new IntersectionObserver(queue, { rootMargin: '-100px 0px -55% 0px', threshold: [0, 1] });
    els.forEach((el) => io.observe(el));
    window.addEventListener('scroll', queue, { passive: true });
    pick();
    return () => {
      io.disconnect();
      window.removeEventListener('scroll', queue);
      cancelAnimationFrame(raf);
    };
  }, [slug]);

  if (!heads.length) return null;
  return (
    <nav className="docs-toc-inner" aria-label="On this page">
      <p className="label docs-toc-title">On this page</p>
      <ul>
        {heads.map((h) => (
          <li key={h.id}>
            <a
              href={`#${h.id}`}
              className={`docs-toc-link${active === h.id ? ' is-on' : ''}`}
              onClick={(e) => {
                e.preventDefault();
                history.replaceState(null, '', `#${h.id}`);
                scrollToHash(`#${h.id}`);
              }}
            >
              {active === h.id && <motion.span layoutId="docs-toc-on" className="docs-toc-on" transition={{ type: 'spring', stiffness: 480, damping: 40 }} />}
              {h.text}
            </a>
          </li>
        ))}
      </ul>
      <a className="docs-toc-edit" href={EDIT} target="_blank" rel="noreferrer">
        Edit on GitHub
        <svg viewBox="0 0 12 12" width="11" height="11" fill="none" aria-hidden>
          <path d="M3 9 9 3M4 3h5v5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </a>
    </nav>
  );
}

function PrevNext({ page }: { page: DocPage }) {
  const i = PAGES.indexOf(page);
  const prev = PAGES[i - 1];
  const next = PAGES[i + 1];
  const link = (p: DocPage, dir: 'prev' | 'next') => (
    <a
      href={hrefOf(p)}
      className={`docs-pn is-${dir}`}
      onClick={(e) => {
        e.preventDefault();
        docsGo(hrefOf(p));
      }}
    >
      <span className="label">{dir === 'prev' ? '← Previous' : 'Next →'}</span>
      <span className="docs-pn-title">{p.title}</span>
    </a>
  );
  return (
    <div className="docs-pns">
      {prev && link(prev, 'prev')}
      {next && link(next, 'next')}
    </div>
  );
}

function SearchButton({ onOpen, compact = false }: { onOpen: () => void; compact?: boolean }) {
  return (
    <button type="button" className={`docs-search-btn${compact ? ' is-compact' : ''}`} onClick={onOpen} aria-label="Search the docs">
      <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden>
        <circle cx="7" cy="7" r="4.8" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="m10.6 10.6 3.4 3.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
      {!compact && (
        <>
          <span>Search docs</span>
          <span className="docs-search-keys">
            <kbd className="kbd">{isMac ? '⌘' : 'Ctrl'}</kbd>
            <kbd className="kbd">K</kbd>
          </span>
        </>
      )}
    </button>
  );
}

function NotFound() {
  return (
    <>
      <p className="eyebrow">Docs</p>
      <h1 className="docs-h1">Page not found</h1>
      <p className="lead docs-lead">There is no docs page at this address.</p>
      <p style={{ marginTop: 24 }}>
        <a
          className="btn solid"
          href="/docs"
          onClick={(e) => {
            e.preventDefault();
            docsGo('/docs');
          }}
        >
          Back to the introduction
        </a>
      </p>
    </>
  );
}

export default function Docs() {
  const path = usePath();
  const slug = path.replace(/^\/docs\/?/, '').replace(/\/+$/, '');
  const page = PAGES.find((p) => p.slug === slug);
  const [menu, setMenu] = useState(false);
  const [search, setSearch] = useState(false);
  const first = useRef(true);

  // Title, and a jump to the hash on first load (e.g. a shared link to a section).
  useEffect(() => {
    document.title = page ? `${page.title} · Cleave docs` : 'Not found · Cleave docs';
    if (first.current) {
      first.current = false;
      if (window.location.hash) window.setTimeout(() => scrollToHash(window.location.hash), 120);
    }
  }, [page]);
  useEffect(() => () => void (document.title = 'Cleave: shoot your shot'), []);

  // index.html names the home page as canonical; a docs page is its own.
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!link) return;
    const home = link.href;
    link.href = `${new URL(home).origin}${path.replace(/\/+$/, '') || '/docs'}`;
    return () => void (link.href = home);
  }, [path]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName);
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setMenu(false);
        setSearch((v) => !v);
      } else if (e.key === '/' && !typing) {
        e.preventDefault();
        setSearch(true);
      } else if (e.key === 'Escape') setMenu(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    lockScroll(menu);
    return () => {
      if (menu) lockScroll(false);
    };
  }, [menu]);
  useEffect(() => setMenu(false), [slug]);

  return (
    <div className="docs">
      {/* Mobile: the sidebar folds into a sticky bar that opens a sheet. */}
      <div className="docs-bar">
        <button type="button" className="docs-bar-menu" aria-expanded={menu} aria-controls="docs-sheet" onClick={() => setMenu((v) => !v)}>
          <span className={`docs-bar-chev${menu ? ' is-open' : ''}`} aria-hidden>
            <svg viewBox="0 0 12 12" width="12" height="12" fill="none">
              <path d="M3 4.5 6 7.5l3-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <span className="docs-bar-group label">{page?.group ?? 'Docs'}</span>
          <span className="docs-bar-title">{page?.title ?? 'Not found'}</span>
        </button>
        <SearchButton compact onOpen={() => setSearch(true)} />
      </div>

      <AnimatePresence>
        {menu && (
          <>
            <motion.div className="docs-sheet-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }} onClick={() => setMenu(false)} />
            <motion.div
              id="docs-sheet"
              className="docs-sheet"
              data-lenis-prevent
              initial={{ opacity: 0, y: -10, clipPath: 'inset(0 0 100% 0 round 18px)' }}
              animate={{ opacity: 1, y: 0, clipPath: 'inset(0 0 0% 0 round 18px)' }}
              exit={{ opacity: 0, y: -6, clipPath: 'inset(0 0 100% 0 round 18px)', transition: { duration: 0.28, ease: [0.65, 0, 0.35, 1] } }}
              transition={{ duration: 0.5, ease: EASE_OUT }}
            >
              <SideNav current={page} idPrefix="docs-sheet" label="Docs pages, menu" onPick={() => setMenu(false)} />
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <div className="docs-grid wrap">
        <aside className="docs-side" data-lenis-prevent>
          <SearchButton onOpen={() => setSearch(true)} />
          <SideNav current={page} idPrefix="docs-side" label="Docs pages" />
        </aside>

        <main className="docs-main">
          <motion.article
            key={slug}
            className="docs-article"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.36, ease: EASE_OUT }}
          >
            {page ? (
              <>
                <header className="docs-head">
                  <p className="eyebrow">{page.group}</p>
                  <h1 className="docs-h1">{page.title}</h1>
                  <p className="lead docs-lead">{page.summary}</p>
                </header>
                <div className="docs-body">
                  <page.Body />
                </div>
                <footer className="docs-foot">
                  <a className="docs-edit" href={EDIT} target="_blank" rel="noreferrer">
                    Edit on GitHub
                    <svg viewBox="0 0 12 12" width="11" height="11" fill="none" aria-hidden>
                      <path d="M3 9 9 3M4 3h5v5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </a>
                  <PrevNext page={page} />
                </footer>
              </>
            ) : (
              <NotFound />
            )}
          </motion.article>
        </main>

        <aside className="docs-toc" data-lenis-prevent>
          <Toc slug={slug} />
        </aside>
      </div>

      <Search open={search} onClose={() => setSearch(false)} />
    </div>
  );
}
