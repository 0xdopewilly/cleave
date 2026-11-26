import { useEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from '../lib/motion';
import './splitflap.css';

// A split-flap display. Each cell steps through the glyph wheel to its target,
// with a real four-leaf flip: the old top falls, then the new bottom lands.
// Only transform and opacity animate, so it stays on the compositor.

const WHEEL = ' 0123456789·-';

function FlapCell({ target, delay }: { target: string; delay: number }) {
  const [cur, setCur] = useState(' ');
  const [prev, setPrev] = useState(' ');
  const [flipKey, setFlipKey] = useState(0);
  const curRef = useRef(' ');

  useEffect(() => {
    if (prefersReducedMotion()) {
      curRef.current = target;
      setCur(target);
      setPrev(target);
      return;
    }
    let timer = 0;
    const step = () => {
      const now = curRef.current;
      if (now === target) return;
      const i = WHEEL.indexOf(now);
      const next = WHEEL[(i + 1) % WHEEL.length]!;
      setPrev(now);
      curRef.current = next;
      setCur(next);
      setFlipKey((k) => k + 1);
      timer = window.setTimeout(step, 70);
    };
    timer = window.setTimeout(step, delay);
    return () => window.clearTimeout(timer);
  }, [target, delay]);

  return (
    <span className="flap" aria-hidden>
      <span className="flap-half flap-top">
        <span>{cur}</span>
      </span>
      <span className="flap-half flap-bottom">
        <span>{prev}</span>
      </span>
      <span key={`a${flipKey}`} className="flap-half flap-top flap-fall">
        <span>{prev}</span>
      </span>
      <span key={`b${flipKey}`} className="flap-half flap-bottom flap-land">
        <span>{cur}</span>
      </span>
    </span>
  );
}

export function SplitFlap({ value, length = 6, start = false, accent = false }: { value: string; length?: number; start?: boolean; accent?: boolean }) {
  const padded = value.padStart(length, '0').slice(-length);
  const shown = start ? padded : ' '.repeat(length);
  return (
    <span className={`splitflap${accent ? ' is-accent' : ''}`} role="img" aria-label={value}>
      {shown.split('').map((c, i) => (
        <FlapCell key={i} target={c} delay={i * 90} />
      ))}
    </span>
  );
}
