// Shared motion vocabulary. Every transition on the site uses these curves, so the motion reads as one system.

export const EASE_OUT = [0.16, 1, 0.3, 1] as const;
export const EASE_IN_OUT = [0.65, 0, 0.35, 1] as const;
export const EASE_SNAP = [0.2, 0.9, 0.1, 1.15] as const;

export const SPRING_SOFT = { type: 'spring', stiffness: 170, damping: 26, mass: 0.9 } as const;
export const SPRING_LOCK = { type: 'spring', stiffness: 520, damping: 30, mass: 0.7 } as const;

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function isFinePointer(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches;
}

/** A short haptic tick on devices that support it. It does nothing anywhere else. */
export function haptic(ms = 12): void {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* not supported */
  }
}
