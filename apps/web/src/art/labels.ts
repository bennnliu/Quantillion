import { formatMoney, MAX_PROFIT_PER_ROUND, TIERS } from '@quantillion/shared';
import type { TowerGeometry } from './geometry';
import { type Box, hits, NAMES_FROM, type SkylineLayout } from './layout';

/** Where the lettering above one roof goes. Coordinates are local to the tower. */
export interface LabelPlace {
  x: number;
  anchor: 'start' | 'middle' | 'end';
  /** Tier name, one entry per line. Empty when only the number is shown. */
  words: string[];
  /** Baseline of the last line. */
  y: number;
  /** Distance between lines. */
  line: number;
  /** Size of the figure. */
  big: number;
  box: Box;
}
export type LabelSize = 'full' | 'compact' | 'hero';

const LINE = { full: 14, compact: 12, hero: 15 } as const;
/** Size of the tier name above a roof. */
export const NAME_SIZE = 13;

/** "$850" has to fit its plot on the narrowest phone. */
const compactFigure = (pitch: number) => (pitch >= 40 ? 13 : pitch >= 34 ? 12 : 11);

function place(
  g: TowerGeometry,
  size: LabelSize,
  words: string[],
  x: number,
  anchor: LabelPlace['anchor'],
  y: number,
): LabelPlace {
  const big =
    size === 'compact'
      ? compactFigure(g.pitch)
      : size === 'hero'
        ? g.u < 0.16
          ? 22
          : 30
        : g.u >= 0.34
          ? 28
          : g.u >= 0.22
            ? 23
            : 20;
  const ch = NAME_SIZE * 0.6;
  const figure = formatMoney(TIERS[g.tier].profit).length;
  const w = Math.max(figure * big * (size === 'compact' ? 0.6 : 0.5), ...words.map((s) => s.length * ch));
  const x0 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
  const top = y - words.length * LINE[size] - (size === 'hero' ? 3 : 0) - big * 0.72;
  return { x, anchor, words, y, line: LINE[size], big, box: { x0, x1: x0 + w, y0: top, y1: y + 3 } };
}

/** Every position a label may take, best first. */
export function labelOptions(g: TowerGeometry, size: LabelSize): LabelPlace[] {
  const name = TIERS[g.tier].name;
  if (g.tier === 'none') {
    if (size === 'compact') return [place(g, size, [], 0, 'middle', -17)];
    // The site board carries the name; the figure stands on it.
    const p = place(g, size, [], 0, 'middle', -46);
    return [{ ...p, box: { ...p.box, x0: -33, x1: 33, y1: -20 } }];
  }
  const ft = g.tier === 'fattail';
  if (size === 'compact') {
    return ft
      ? // Beside the spire, and one line higher when Fat Tails stand side by side.
        [5, 22].flatMap((up) => [
          place(g, size, [], -7, 'end', g.roofY - up),
          place(g, size, [], 9, 'start', g.roofY - up),
        ])
      : [place(g, size, [], 0, 'middle', g.topY - 5)];
  }
  if (ft) {
    const off = 11 + 35 * g.u ** 0.5;
    const y = g.roofY - 6;
    // Higher up the spire when a tall neighbour's label or the axis is in the way.
    return [
      place(g, size, [name], -off, 'end', y),
      place(g, size, [name], off, 'start', y),
      place(g, size, [name], -off, 'end', y - 22),
      place(g, size, [name], off, 'start', y - 14),
    ];
  }
  const split = name.split(' ');
  const y = g.topY - 6;
  const one = place(g, size, [name], 0, 'middle', y);
  if (split.length === 1) return [one];
  const two = place(g, size, split, 0, 'middle', y);
  return g.pitch < 120 && name.length > 10 ? [two] : [one, two];
}

/** Where a tower starts to be in the way. A spire is a hairline: lettering may stand beside it. */
const roofTop = (g: TowerGeometry) => (g.tier === 'fattail' ? g.roofY : g.topY);

const moved = (b: Box, x: number, y: number): Box => ({ x0: b.x0 + x, x1: b.x1 + x, y0: b.y0 + y, y1: b.y1 + y });

/** Picks one position per tower so that no two labels touch: the cheapest chain, since only neighbours can meet. */
export function placeLabels(l: SkylineLayout, geos: ReadonlyArray<TowerGeometry | null>) {
  if (l.size === 'mini') return { places: geos.map(() => null), boxes: [] as Box[] };
  const size = l.size;
  const at = geos.map((g, i) =>
    g ? labelOptions(g, size).map((p) => ({ p, b: moved(p.box, l.cx[i]!, l.groundY) })) : [{ p: null, b: null }],
  );
  // A large chart stands in a wide margin: a label may use it.
  const edge = size === 'full' && l.w >= NAMES_FROM ? -56 : 2;
  // Above its highest figure the axis is free.
  const axisTop = l.groundY - MAX_PROFIT_PER_ROUND * l.u - 9;
  const alone = (i: number, k: number): number => {
    const { b } = at[i]![k]!;
    if (!b) return 0;
    let c = k * 0.1 + (b.x1 > l.axisX - 4 && b.y1 > axisTop ? 4 : 0) + (b.x0 < edge ? 4 + (edge - b.x0) * 0.02 : 0);
    for (const j of [i - 1, i + 1]) {
      const n = geos[j];
      const x = l.cx[j]!;
      // Nor over a neighbour's roof.
      if (n && hits(b, { x0: x + n.left, x1: x + n.right, y0: l.groundY + roofTop(n), y1: l.groundY })) c += 1;
    }
    return c;
  };
  let costs = [0];
  const from: number[][] = [];
  at.forEach((opts, i) => {
    from[i] = [];
    costs = opts.map((o, k) => {
      let low = Number.POSITIVE_INFINITY;
      costs.forEach((c, j) => {
        const q = i > 0 ? at[i - 1]![j]!.b : null;
        const v = c + (q && o.b && hits(q, o.b, size === 'full' ? 7 : 3) ? 10 : 0);
        if (v < low) {
          low = v;
          from[i]![k] = j;
        }
      });
      return low + alone(i, k);
    });
  });
  let k = costs.indexOf(Math.min(...costs));
  const chosen = at.map((o) => o[0]!);
  for (let i = at.length - 1; i >= 0; i--) {
    chosen[i] = at[i]![k]!;
    k = from[i]![k]!;
  }
  return { places: chosen.map((c) => c.p), boxes: chosen.map((c) => c.b).filter((b): b is Box => b !== null) };
}
