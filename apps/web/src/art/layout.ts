import type { Lod } from './geometry';
import { clamp } from './rng';

export type SkylineSize = 'full' | 'compact' | 'mini';
export interface SkylineLayout {
  w: number;
  h: number;
  size: SkylineSize;
  axisW: number;
  below: number;
  /** px per bps */
  u: number;
  /** Plot pitch */
  P: number;
  left: number;
  cx: number[];
  groundY: number;
  axisX: number;
  lod: Lod;
}
export const PLOTS = 7;
/** Top rule of the drawing, in bps. Only the Fat Tail spire crosses it. */
export const FRAME_BPS = 119;

export function skylineLayout(size: SkylineSize, w: number, h: number): SkylineLayout {
  const axisW = size === 'full' ? 132 : size === 'compact' ? 44 : 0;
  const below = size === 'full' ? 72 : size === 'compact' ? 30 : 6;
  const u = clamp((h - below) / 130, 0.4, 3.2);
  const P = Math.max(20, Math.min(150, (w - axisW - 24) / PLOTS));
  const left = Math.max(12, (w - axisW - PLOTS * P) / 2);
  return {
    w,
    h,
    size,
    axisW,
    below,
    u,
    P,
    left,
    cx: Array.from({ length: PLOTS }, (_, i) => left + P / 2 + i * P),
    groundY: h - below,
    axisX: left + PLOTS * P + (size === 'full' ? 4 : 2),
    lod: size === 'mini' ? 1 : size === 'full' && u >= 2.6 ? 3 : 2,
  };
}

export interface LabelIn {
  y: number;
  gap: number;
}
/** Moves labels apart by the least total distance (pool adjacent violators). Input order is kept. */
export function spread(items: readonly LabelIn[]): number[] {
  const order = items.map((_, i) => i).sort((a, b) => items[a]!.y - items[b]!.y);
  const off: number[] = [];
  let acc = 0;
  order.forEach((id, k) => {
    if (k > 0) acc += (items[order[k - 1]!]!.gap + items[id]!.gap) / 2;
    off.push(acc);
  });
  const blocks: Array<{ sum: number; n: number }> = [];
  order.forEach((id, k) => {
    blocks.push({ sum: items[id]!.y - off[k]!, n: 1 });
    while (blocks.length > 1) {
      const b = blocks[blocks.length - 1]!;
      const a = blocks[blocks.length - 2]!;
      if (a.sum / a.n <= b.sum / b.n) break;
      a.sum += b.sum;
      a.n += b.n;
      blocks.pop();
    }
  });
  const out = new Array<number>(items.length);
  let k = 0;
  for (const b of blocks) for (let i = 0; i < b.n; i++, k++) out[order[k]!] = b.sum / b.n + off[k]!;
  return out;
}

export function shortCaption(s: string, max = 16): string {
  const c = [...s.trim()];
  return c.length <= max
    ? c.join('')
    : `${c
        .slice(0, max - 1)
        .join('')
        .trimEnd()}…`;
}
