import { MAX_PROFIT_PER_ROUND, SCORING_TIER_IDS, TIERS } from '@quantillion/shared';
import { type Lod, SPIRE_RISE } from './geometry';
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
  /** Size of the lettering a player must read. */
  type: 13;
}
export const PLOTS = 7;
/** Narrower charts leave the tier names to the roofs and give the axis' room to the towers. */
export const NAMES_FROM = 860;

/** Height from which a narrow chart has a second pair of rows for its captions. */
const DEEP_FROM = 280;

/** Height of the sheet above the ground, in dollars: the highest roof and the spire of a Fat Tail. */
export const HEADROOM = MAX_PROFIT_PER_ROUND + SPIRE_RISE;
/** Lettering that stands above the $1,000 roof beside the spire (full), and above the tip of the spire (compact), px. */
const LETTERS = { full: 44, compact: 32, mini: 0 } as const;

export function skylineLayout(size: SkylineSize, w: number, h: number): SkylineLayout {
  // Room for "$1,000", and on wide sheets for the tier names beside it.
  // On a phone just "AVG $1,000": the tag must always say whose figure it is.
  const axisW = size === 'full' ? (w < NAMES_FROM ? 124 : 178) : size === 'compact' ? (w < 560 ? 80 : 88) : 0;
  // Narrow plots stagger their captions, two lines each. A low sheet needs the height for its towers.
  const below = size === 'full' ? (w < NAMES_FROM && h >= DEEP_FROM ? 100 : 72) : size === 'compact' ? 30 : 6;
  // On narrow plots, as on phones, the label of a Fat Tail stands on the tip of its spire and not beside it.
  const beside = size === 'full' && w >= NAMES_FROM;
  const letters = size === 'full' && !beside ? 40 : LETTERS[size];
  const u = clamp(
    Math.min((h - below - 6) / HEADROOM, (h - below - letters) / (beside ? MAX_PROFIT_PER_ROUND : HEADROOM)),
    0.04,
    0.54,
  );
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
    type: 13,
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

export function shortCaption(s: string, max = 16): string {
  const c = [...s.trim()];
  return c.length <= max
    ? c.join('')
    : `${c
        .slice(0, max - 1)
        .join('')
        .trimEnd()}…`;
}

/**
 * Picks one option per plot, the cheapest chain in which nothing clashes. Options may reach two plots away, so every
 * choice is checked against the two before it.
 */
export function choose<T>(
  options: ReadonlyArray<readonly T[]>,
  cost: (option: T, index: number) => number,
  clash: (a: T, b: T) => boolean,
): T[] {
  const CLASH = 1e4;
  const none = [null];
  const at = (i: number): ReadonlyArray<T | null> => options[i] ?? none;
  // best[a][b]: the cheapest chain that ends with choice a on the last plot but one and choice b on the last.
  let best = [[0]];
  const from: number[][][] = [];
  options.forEach((now, i) => {
    const [far, near] = [at(i - 2), at(i - 1)];
    const own = now.map((q) => cost(q, i));
    const hit = (list: ReadonlyArray<T | null>) =>
      list.map((a) => now.map((q) => (a !== null && clash(a, q) ? CLASH : 0)));
    const [hitFar, hitNear] = [hit(far), hit(near)];
    from[i] = near.map(() => now.map(() => 0));
    best = near.map((_, b) =>
      now.map((_, k) => {
        let low = Number.POSITIVE_INFINITY;
        for (let a = 0; a < far.length; a++) {
          const c = best[a]![b]! + hitFar[a]![k]!;
          if (c < low) {
            low = c;
            from[i]![b]![k] = a;
          }
        }
        return low + hitNear[b]![k]! + own[k]!;
      }),
    );
  });
  let [b, k] = [0, 0];
  best.forEach((row, x) => {
    row.forEach((c, y) => {
      if (c < best[b]![k]!) [b, k] = [x, y];
    });
  });
  const out: T[] = [];
  for (let i = options.length - 1; i >= 0; i--) {
    out[i] = options[i]![k]!;
    [b, k] = [from[i]![b]![k]!, b];
  }
  return out;
}

export const LEVELS = [...SCORING_TIER_IDS].reverse().map((id) => TIERS[id]);

/** Label heights beside the axis: one per level, then the average tag. They never touch and never pass zero. */
export function axisLabels(l: SkylineLayout, average: number | null): number[] {
  const yOf = (b: number) => l.groundY - b * l.u;
  const items = LEVELS.map((t) => ({ y: yOf(t.profit), gap: l.size === 'full' ? 14.5 : 13 }));
  if (average !== null) items.push({ y: yOf(average), gap: l.size === 'full' ? 20 : 17 });
  return spreadAbove(items, { y: l.groundY, gap: 12 });
}

/** The highest its top figure can go: an average near $1,000 pushes it up. */
export function axisTop(l: SkylineLayout): number {
  const tops = Array.from({ length: 51 }, (_, i) => axisLabels(l, i * 20)[0]!);
  return Math.min(...tops, axisLabels(l, null)[0]!) - 7;
}
