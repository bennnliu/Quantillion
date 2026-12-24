import { MAX_PROFIT_PER_ROUND } from '@quantillion/shared';
import type { Lod } from './geometry';
import { clamp } from './rng';

export type SkylineSize = 'full' | 'compact' | 'mini';
export interface SkylineLayout {
  w: number;
  h: number;
  size: SkylineSize;
  axisW: number;
  below: number;
  /** px per dollar */
  u: number;
  /** Plot pitch */
  P: number;
  left: number;
  cx: number[];
  groundY: number;
  axisX: number;
  lod: Lod;
  /** Size of the lettering a player must read: 13 on every wide sheet, 11 on a phone. */
  type: 11 | 13;
}
export const PLOTS = 7;
/** Narrower charts leave the tier names to the roofs and give the axis' room to the towers. */
export const NAMES_FROM = 860;

export function skylineLayout(size: SkylineSize, w: number, h: number): SkylineLayout {
  // Room for "$1,000", and on wide sheets for the tier names beside it.
  const axisW = size === 'full' ? (w < NAMES_FROM ? 124 : 158) : size === 'compact' ? (w < 560 ? 60 : 88) : 0;
  const below = size === 'full' ? 72 : size === 'compact' ? 30 : 6;
  const u = clamp((h - below) / (1.3 * MAX_PROFIT_PER_ROUND), 0.04, 0.54);
  // Tall sheets get wider plots, so the towers keep their proportions.
  const P = Math.max(20, Math.min(clamp(u * 460, 150, 200), (w - axisW - 24) / PLOTS));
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
    type: size === 'full' || w >= 560 ? 13 : 11,
    lod: size === 'mini' ? 1 : size === 'full' && u >= 0.26 ? 3 : 2,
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

/** `spread`, but nothing sinks past `floor`: labels near the ground stack upwards instead. */
export function spreadAbove(items: readonly LabelIn[], floor: LabelIn): number[] {
  const out = spread(items);
  const order = items.map((_, i) => i).sort((a, b) => out[a]! - out[b]! || a - b);
  let below = floor;
  for (let k = order.length - 1; k >= 0; k--) {
    const i = order[k]!;
    const gap = items[i]!.gap;
    out[i] = Math.min(out[i]!, below.y - (below.gap + gap) / 2);
    below = { y: out[i]!, gap };
  }
  return out;
}

export interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}
export const hits = (a: Box, b: Box, pad = 0) =>
  a.x0 < b.x1 + pad && b.x0 < a.x1 + pad && a.y0 < b.y1 + pad && b.y0 < a.y1 + pad;

/** What is left of the span a..b at height y once every box near it is taken out. */
export function lineAround(a: number, b: number, y: number, boxes: readonly Box[], pad = 5): Array<[number, number]> {
  const cuts = boxes
    .filter((q) => y > q.y0 - 4 && y < q.y1 + 3)
    .map((q) => [q.x0 - pad, q.x1 + pad] as const)
    .sort((p, q) => p[0] - q[0]);
  const out: Array<[number, number]> = [];
  let x = a;
  for (const [p, q] of cuts) {
    if (p - x > 6) out.push([x, p]);
    x = Math.max(x, q);
  }
  if (b - x > 2) out.push([x, b]);
  return out;
}

/** Caption on at most two lines of `max` characters, broken at spaces or inside a very long word. Only line two is cut. */
export function wrapCaption(s: string, max: number): string[] {
  const words = s.trim().split(/\s+/);
  let first = words.shift() ?? '';
  const chars = [...first];
  if (chars.length > max) {
    first = `${chars.slice(0, max - 1).join('')}-`;
    words.unshift(chars.slice(max - 1).join(''));
    return [first, shortCaption(words.join(' '), max)];
  }
  while (words.length && [...first].length + 1 + [...words[0]!].length <= max) first += ` ${words.shift()}`;
  if (!words.length) return [first];
  return [first, shortCaption(words.join(' '), max)];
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
