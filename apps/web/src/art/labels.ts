import { formatMoney, TIERS } from '@quantillion/shared';
import type { TowerGeometry } from './geometry';
import { axisTop, type Box, choose, hits, NAMES_FROM, type SkylineLayout, shortCaption } from './layout';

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
  /** How far this is from the natural place, for the choice between several. */
  cost: number;
}
export type LabelSize = 'full' | 'compact' | 'hero';

const LINE = { full: 14, compact: 12, hero: 15 } as const;
/** Size of the tier name above a roof. */
export const NAME_SIZE = 13;

/** The largest size in which the figure stays on its own plot. "$1,000" is wider than the plots of a small phone. */
const compactFigure = (pitch: number, chars: number) => [13, 12].find((size) => chars * size * 0.6 + 2 <= pitch) ?? 11;

function place(
  g: TowerGeometry,
  size: LabelSize,
  words: string[],
  x: number,
  anchor: LabelPlace['anchor'],
  y: number,
  cost = 0,
  small = false,
): LabelPlace {
  const figure = formatMoney(TIERS[g.tier].profit).length;
  const big =
    size === 'compact'
      ? compactFigure(g.pitch, figure)
      : size === 'hero'
        ? small || g.u < 0.16
          ? 22
          : 30
        : g.u >= 0.34
          ? 28
          : g.u >= 0.22
            ? 23
            : 20;
  const ch = NAME_SIZE * 0.6;
  const w = Math.max(figure * big * (size === 'compact' ? 0.6 : 0.5), ...words.map((s) => s.length * ch));
  const x0 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
  const top = y - words.length * LINE[size] - (size === 'hero' ? 3 : 0) - big * 0.72;
  return { x, anchor, words, y, line: LINE[size], big, cost, box: { x0, x1: x0 + w, y0: top, y1: y + 3 } };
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
    // A Fat Tail wears its figure on the tip of the spire, in two levels when they stand side by side.
    const y = g.topY - (ft ? 3 : 5);
    return [0, 15].flatMap((up) =>
      [0, -0.08, 0.08].map((lean) => place(g, size, [], lean * g.pitch, 'middle', y - up, up + Math.abs(lean) * 10)),
    );
  }
  if (ft) {
    const off = 11 + 35 * g.u ** 0.5;
    const y = g.roofY - 6;
    // Beside the spire, on the side that is free. Higher up it when a tall neighbour's label is in the way.
    const at = (words: string[], cost: number, small = false) =>
      [0, 8, 16, 24, 32, 40].flatMap((up) => [
        place(g, size, words, -off, 'end', y - up, cost + up * 0.02, small),
        place(g, size, words, off, 'start', y - up, cost + up * 0.02 + 0.1, small),
      ]);
    // Alone over its own plot, where the sheet leaves the room.
    const tip = size === 'full' ? [place(g, size, [name], 0, 'middle', g.topY - 3, g.pitch < 100 ? -1 : 2)] : [];
    return [...tip, ...at([name], 0), ...(size === 'hero' ? at([name], 3, true) : []), ...at([], 6, true)];
  }
  const y = g.topY - 6;
  const split = name.split(' ');
  const wide = g.pitch < 120 && name.length > 10;
  const forms: Array<[string[], number]> = [[split, split.length > 1 && !wide ? 1 : 0]];
  if (split.length > 1 && !wide) forms.unshift([[name], 0]);
  // A label may lean out of the way of its neighbour. Last of all it gives up the name, never the figure.
  forms.push([[], 6]);
  return forms.flatMap(([words, cost]) =>
    [0, -0.07, 0.07, -0.14, 0.14, -0.21, 0.21].map((lean) =>
      place(g, size, words, lean * g.pitch, 'middle', y, cost + Math.abs(lean) * 5),
    ),
  );
}

/** Where a tower starts to be in the way. A spire is a hairline: lettering may stand beside it. */
const roofTop = (g: TowerGeometry) => (g.tier === 'fattail' ? g.roofY : g.topY);

export const moved = (b: Box, x: number, y: number): Box => ({
  x0: b.x0 + x,
  x1: b.x1 + x,
  y0: b.y0 + y,
  y1: b.y1 + y,
});

/** What the lettering of the sheet may use: a wide chart stands in a margin of its own. */
export const sheetEdge = (l: SkylineLayout): Box => ({
  // The paper beside the drawing. In windows under 1000 px, where it is up to 936 px wide, only the gutter is left.
  x0: l.size !== 'full' || l.w < NAMES_FROM ? 2 : l.w < 940 ? -28 : -56,
  x1: l.w - 2,
  y0: 0,
  y1: l.h,
});
/** The price axis with its figures. Above its highest figure the sheet is free. */
export const axisBox = (l: SkylineLayout): Box => ({
  x0: l.axisX - 3,
  x1: l.w,
  y0: axisTop(l),
  y1: l.groundY + 10,
});
const outside = (b: Box, a: Box) =>
  Math.max(0, a.x0 - b.x0) + Math.max(0, b.x1 - a.x1) + Math.max(0, a.y0 - b.y0) + Math.max(0, b.y1 - a.y1);

/** Picks one position per tower so that no label meets another one, a neighbour's roof, the axis or the edge. */
export function placeLabels(l: SkylineLayout, geos: ReadonlyArray<TowerGeometry | null>) {
  if (l.size === 'mini') return { places: geos.map(() => null), boxes: [] as Box[] };
  const size = l.size;
  const sheet = sheetEdge(l);
  const axis = axisBox(l);
  type Option = { p: LabelPlace | null; b: Box | null };
  const options = geos.map((g, i): Option[] =>
    g ? labelOptions(g, size).map((p) => ({ p, b: moved(p.box, l.cx[i]!, l.groundY) })) : [{ p: null, b: null }],
  );
  const cost = ({ p, b }: Option, i: number): number => {
    if (!p || !b) return 0;
    let c = p.cost;
    const over = outside(b, sheet);
    if (over > 0) c += 1e3 + over;
    if (hits(b, axis)) c += 1e3;
    for (const j of [i - 1, i + 1]) {
      const n = geos[j];
      if (!n) continue;
      const x = l.cx[j]!;
      const roof = { x0: x + n.left, x1: x + n.right, y0: l.groundY + roofTop(n), y1: l.groundY };
      const spire = { x0: x - 2, x1: x + 4, y0: l.groundY + n.topY, y1: l.groundY };
      if (hits(b, roof)) c += 12;
      if (hits(b, spire)) c += 12;
    }
    return c;
  };
  const pad = size === 'full' ? 6 : 2;
  const chosen = choose(options, cost, (a, b) => a.b !== null && b.b !== null && hits(a.b, b.b, pad));
  return { places: chosen.map((c) => c.p), boxes: chosen.map((c) => c.b).filter((b): b is Box => b !== null) };
}

/* ---------- Captions under the plots ---------- */

export interface Caption {
  lines: string[];
  /** Baseline of the first line, below the ground. */
  y: number;
  box: Box;
}
/** Baselines of the two rows of captions. */
const ROWS = [52, 66] as const;
const CH = 0.6;
/** Between two answers on one row: more than a space, so that they never read as one. */
const GAP = 13;

const longest = (lines: readonly string[]) => Math.max(...lines.map((s) => [...s].length));

/** Every way to break a text on two lines at a space. */
function halves(s: string): string[][] {
  const words = s.split(/\s+/);
  return words.slice(1).map((_, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')]);
}

/**
 * The answers below the plots. Each stands on one line, on two, or alone on the second row with room to both sides,
 * so that a long answer is read in full wherever its neighbours leave the room. Only what still does not fit is cut.
 */
export function placeCaptions(l: SkylineLayout, texts: ReadonlyArray<string | null>): Array<Caption | null> {
  if (l.size !== 'full') return texts.map(() => null);
  const ch = l.type * CH;
  const sheet = sheetEdge(l);
  // The axis stands on the ground line; below it the row is free up to the title block.
  const right = Math.min(l.w - 2, l.axisX + 24);
  type Option = { c: Caption | null; cost: number };
  const make = (i: number, lines: string[], row: 0 | 1, cost: number): Option => {
    const half = (longest(lines) * ch) / 2;
    const x = l.cx[i]!;
    const y = ROWS[row];
    const box = {
      x0: x - half,
      x1: x + half,
      y0: l.groundY + y - 10,
      y1: l.groundY + y + (lines.length - 1) * (ROWS[1] - ROWS[0]) + 3,
    };
    const over = Math.max(0, sheet.x0 - box.x0) + Math.max(0, box.x1 - right);
    return { c: { lines, y, box }, cost: cost + (over > 0 ? 1e3 + over : 0) };
  };
  const options = texts.map((raw, i): Option[] => {
    const text = raw?.trim().replace(/\s+/g, ' ');
    if (!text) return [{ c: null, cost: 0 }];
    const n = [...text].length;
    // A line that reaches over its neighbours' plots goes to the second row first.
    const out = [make(i, [text], 0, n * ch + GAP > l.P ? 3 : 0), make(i, [text], 1, 2)];
    for (const two of halves(text)
      .sort((a, b) => longest(a) - longest(b))
      .slice(0, 2))
      out.push(make(i, two, 0, 1 + longest(two) * 0.01));
    // What a plot offers alone, with half of its neighbours' room, and with all of it.
    for (const share of [1, 1.5, 2, 2.9]) {
      const max = Math.max(4, Math.floor((l.P * share - GAP) / ch));
      if (n > max) {
        out.push(make(i, [shortCaption(text, max)], 1, 34 - share * 2));
        if (share === 1) out.push(make(i, [shortCaption(text, max)], 0, 36));
      }
      const cut = twoLines(text, max);
      if (cut) out.push(make(i, cut, 0, 30 - share * 2));
    }
    return out;
  });
  return choose(
    options,
    (o) => o.cost,
    (a, b) =>
      a.c !== null &&
      b.c !== null &&
      a.c.box.x1 + GAP > b.c.box.x0 &&
      a.c.box.y0 < b.c.box.y1 &&
      b.c.box.y0 < a.c.box.y1,
  ).map((o) => o.c);
}

/** Two lines of `max` characters, broken at a space, the second one cut. */
function twoLines(s: string, max: number): string[] | null {
  const words = s.split(' ');
  let first = '';
  while (words.length > 1 && (first ? [...first].length + 1 : 0) + [...words[0]!].length <= max)
    first += `${first ? ' ' : ''}${words.shift()}`;
  return first ? [first, shortCaption(words.join(' '), max)] : null;
}
