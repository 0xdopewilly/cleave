// The chirograph seam. Its teeth come from the bytes of a commitment, so every
// pair gets a unique cut, and both halves are drawn from the same points so they
// interlock exactly.

export interface SeamGeometry {
  left: string;
  right: string;
  seam: string;
  points: Array<[number, number]>;
}

export function hexBytes(hex: string): number[] {
  const clean = hex.replace(/^0x/, '').replace(/[^0-9a-f]/gi, '');
  const out: number[] = [];
  for (let i = 0; i + 1 < clean.length; i += 2) out.push(parseInt(clean.slice(i, i + 2), 16));
  return out.length ? out : [0];
}

export function seamGeometry(
  seed: string,
  box: { x0: number; y0: number; x1: number; y1: number },
  teeth = 12,
  amplitude: [number, number] = [10, 34],
): SeamGeometry {
  const bytes = hexBytes(seed);
  const cx = (box.x0 + box.x1) / 2;
  const n = teeth * 2;
  const step = (box.y1 - box.y0) / n;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= n; i++) {
    const y = box.y0 + i * step;
    if (i === 0 || i === n) {
      pts.push([cx, y]);
      continue;
    }
    const b = bytes[i % bytes.length] ?? 0;
    const off = amplitude[0] + (b % (amplitude[1] - amplitude[0] + 1));
    pts.push([i % 2 === 0 ? cx - off : cx + off, y]);
  }
  const f = (p: [number, number]) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;
  const seam = `M${pts.map(f).join(' L')}`;
  const left = `M${box.x0},${box.y0} L${pts.map(f).join(' L')} L${box.x0},${box.y1} Z`;
  const rev = pts.slice().reverse();
  const right = `M${f(pts[0]!)} L${box.x1},${box.y0} L${box.x1},${box.y1} L${rev.map(f).join(' L')} Z`;
  return { left, right, seam, points: pts };
}
