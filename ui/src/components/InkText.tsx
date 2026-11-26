import { useMemo, useRef, type ReactNode } from 'react';
import { motion, useScroll, useTransform, type MotionValue } from 'motion/react';
import { prefersReducedMotion } from '../lib/motion';

// Prose that inks in word by word as it scrolls through the viewport, like a
// sheet going through a press. Each word's opacity is a motion value, so it
// costs no React renders.

function Word({ p, range, children }: { p: MotionValue<number>; range: [number, number]; children: ReactNode }) {
  const opacity = useTransform(p, range, [0.14, 1], { clamp: true });
  return <motion.span style={{ opacity }}>{children}</motion.span>;
}

export function InkText({ text, className, offset = ['start 0.88', 'end 0.42'] }: { text: string; className?: string; offset?: [string, string] }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: offset as never });
  const words = useMemo(() => text.split(/\s+/), [text]);
  if (prefersReducedMotion()) return <p className={className}>{text}</p>;
  return (
    <p ref={ref} className={className} aria-label={text}>
      {words.map((w, i) => (
        <span key={i} aria-hidden>
          <Word p={scrollYProgress} range={[i / words.length, Math.min(1, (i + 2.5) / words.length)]}>
            {w}
          </Word>{' '}
        </span>
      ))}
    </p>
  );
}
