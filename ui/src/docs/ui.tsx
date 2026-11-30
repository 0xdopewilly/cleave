import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { highlight, type Lang } from './highlight';
import { docsGo, slugify, textOf } from './route';
import { scrollToHash } from '../components/Nav';

// Building blocks for docs pages: headings with anchors, code blocks, callouts,
// tables, steps and link cards.

function Anchor({ id }: { id: string }) {
  return (
    <a
      href={`#${id}`}
      className="doc-anchor"
      aria-label="Link to this section"
      onClick={(e) => {
        e.preventDefault();
        history.replaceState(null, '', `#${id}`);
        scrollToHash(`#${id}`);
      }}
    >
      #
    </a>
  );
}

export function H2({ children, id }: { children: ReactNode; id?: string }) {
  const sid = id ?? slugify(textOf(children));
  return (
    <h2 id={sid} className="doc-h2">
      {children}
      <Anchor id={sid} />
    </h2>
  );
}

export function H3({ children, id }: { children: ReactNode; id?: string }) {
  const sid = id ?? slugify(textOf(children));
  return (
    <h3 id={sid} className="doc-h3">
      {children}
    </h3>
  );
}

/** Inline code. */
export function C({ children }: { children: ReactNode }) {
  return <code className="ic">{children}</code>;
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

const LANG_LABEL: Record<Lang, string> = { ts: 'TypeScript', compact: 'Compact', bash: 'Terminal', text: 'Text', json: 'JSON' };

export function Code({ code, lang = 'ts', title }: { code: string; lang?: Lang; title?: string }) {
  const [copied, setCopied] = useState(false);
  const src = code.replace(/^\n/, '').replace(/\s+$/, '');
  const toks = highlight(src, lang);
  return (
    <figure className="doc-code">
      <figcaption className="doc-code-head">
        <span className="doc-code-title">
          <span className="doc-code-dot" aria-hidden />
          {title ?? LANG_LABEL[lang]}
        </span>
        {title && <span className="doc-code-lang">{LANG_LABEL[lang]}</span>}
        <button
          type="button"
          className={`doc-copy${copied ? ' is-copied' : ''}`}
          aria-label={copied ? 'Copied' : 'Copy code'}
          onClick={async () => {
            if (await copyText(src)) {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1600);
            }
          }}
        >
          <AnimatePresence mode="popLayout" initial={false}>
            {copied ? (
              <motion.span key="ok" className="doc-copy-in" initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -10, opacity: 0 }} transition={{ duration: 0.22 }}>
                <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden>
                  <path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                Copied
              </motion.span>
            ) : (
              <motion.span key="cp" className="doc-copy-in" initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -10, opacity: 0 }} transition={{ duration: 0.22 }}>
                <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden>
                  <rect x="5" y="5" width="8.5" height="8.5" rx="2" fill="none" stroke="currentColor" strokeWidth="1.4" />
                  <path d="M10.5 3.2V3a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 3v5A1.5 1.5 0 0 0 4 9.5h.3" fill="none" stroke="currentColor" strokeWidth="1.4" />
                </svg>
                Copy
              </motion.span>
            )}
          </AnimatePresence>
        </button>
      </figcaption>
      {/* Focusable, so a keyboard can scroll a long line sideways. */}
      <pre className={`doc-pre lang-${lang}`} tabIndex={0} aria-label={`${title ?? LANG_LABEL[lang]} code`}>
        <code>
          {toks.map(([cls, t], i) =>
            cls ? (
              <span key={i} className={cls}>
                {t}
              </span>
            ) : (
              t
            ),
          )}
        </code>
      </pre>
    </figure>
  );
}

export function Callout({ kind = 'note', title, children }: { kind?: 'note' | 'warning'; title?: string; children: ReactNode }) {
  return (
    <aside className={`doc-callout is-${kind}`} role="note">
      <span className="doc-callout-icon" aria-hidden>
        {kind === 'warning' ? (
          <svg viewBox="0 0 16 16" width="15" height="15">
            <path d="M8 1.8 15 14H1z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
            <path d="M8 6.2v3.6M8 11.6v.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        ) : (
          <svg viewBox="0 0 16 16" width="15" height="15">
            <circle cx="8" cy="8" r="6.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
            <path d="M8 7.2v4M8 4.6v.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        )}
      </span>
      <div className="doc-callout-body">
        {title && <p className="doc-callout-title">{title}</p>}
        {children}
      </div>
    </aside>
  );
}

export function Table({ head, rows, mono = [] }: { head: ReactNode[]; rows: ReactNode[][]; mono?: number[] }) {
  return (
    <div className="doc-table-wrap">
      <table className="doc-table" style={{ '--min-w': `${Math.max(540, head.length * 120)}px` } as React.CSSProperties}>
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                // On a phone each row becomes a card, and each value is shown under its column's name.
                <td key={j} className={mono.includes(j) ? 'mono' : undefined} data-label={j > 0 && typeof head[j] === 'string' && head[j] ? (head[j] as string) : undefined}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Steps({ children }: { children: ReactNode }) {
  return <ol className="doc-steps">{children}</ol>;
}

export function Step({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <li className="doc-step">
      <p className="doc-step-title">{title}</p>
      {children && <div className="doc-step-body">{children}</div>}
    </li>
  );
}

export function Cards({ children }: { children: ReactNode }) {
  return <div className="doc-cards">{children}</div>;
}

export function Card({ to, title, children, external = false }: { to: string; title: string; children?: ReactNode; external?: boolean }) {
  return (
    <a
      href={to}
      className="doc-card"
      target={external ? '_blank' : undefined}
      rel={external ? 'noreferrer' : undefined}
      onClick={
        external
          ? undefined
          : (e) => {
              e.preventDefault();
              docsGo(to);
            }
      }
    >
      <span className="doc-card-title">{title}</span>
      {children && <span className="doc-card-desc">{children}</span>}
      <span className="doc-card-arrow" aria-hidden>
        <svg viewBox="0 0 12 12" width="12" height="12" fill="none">
          <path d="M3 9 9 3M4 3h5v5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    </a>
  );
}

/** An in-docs link that skips the full-page transition. */
export function L({ to, children }: { to: string; children: ReactNode }) {
  const external = /^https?:/.test(to);
  if (to.startsWith('#'))
    return (
      <a
        href={to}
        className="doc-link"
        onClick={(e) => {
          e.preventDefault();
          history.replaceState(null, '', to);
          scrollToHash(to);
        }}
      >
        {children}
      </a>
    );
  return (
    <a
      href={to}
      className="doc-link"
      target={external ? '_blank' : undefined}
      rel={external ? 'noreferrer' : undefined}
      onClick={
        external
          ? undefined
          : (e) => {
              e.preventDefault();
              docsGo(to);
            }
      }
    >
      {children}
    </a>
  );
}

/** A labelled value row, for key facts. */
export function Facts({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="doc-facts">
      {items.map(([k, v], i) => (
        <div key={i}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A full hex value that stays on one line and truncates in the middle on small screens. */
export function Hash({ value, href }: { value: string; href?: string }) {
  const body = (
    <span className="doc-hash" title={value}>
      <span className="doc-hash-a">{value.slice(0, -10)}</span>
      <span className="doc-hash-b">{value.slice(-10)}</span>
    </span>
  );
  return href ? (
    <a href={href} target="_blank" rel="noreferrer" className="doc-link">
      {body}
    </a>
  ) : (
    body
  );
}
