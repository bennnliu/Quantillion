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

/** Width of one letter of the mono, a little over its true 0.6: a browser that rounds letters to whole pixels adds that. */
const CH = 0.62;

function place(
  g: TowerGeometry,
  size: LabelSize,
  words: string[],
  x: number,
  anchor: LabelPlace['anchor'],
  y: number,
  cost = 0,
  /** Below the usual size of the figure: compact and hero have one for tight places. */
  figureSize = 0,
): LabelPlace {
  const figure = formatMoney(TIERS[g.tier].profit).length;
  const big =
    figureSize ||
    (size === 'compact'
      ? NAME_SIZE
      : size === 'hero'
        ? g.u < 0.16
          ? 22
          : 30
        : g.u >= 0.34
          ? 28
          : g.u >= 0.22
            ? 23
            : 20);
  const ch = NAME_SIZE * CH;
  const w = Math.max(figure * big * (size === 'compact' ? CH : 0.5), ...words.map((s) => s.length * ch));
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
    return [0, 12, 11].flatMap((figure) =>
      [0, 15].flatMap((up) =>
        [0, -0.08, 0.08, -0.35].map((lean) => {
          // Only a small phone with "$1,000" side by side needs smaller figures.
          const cost = up * 0.3 + Math.abs(lean) * 60 + (figure ? 60 - figure * 2 : 0);
          return place(g, size, [], lean * g.pitch, 'middle', y - up, cost, figure);
        }),
      ),
    );
  }
  if (ft) {
    const off = 11 + 35 * g.u ** 0.5;
    const y = g.roofY - 6;
    // Beside the spire, on the side that is free. Higher up it when a tall neighbour's label is in the way.
    const at = (words: string[], cost: number, figure = 0) =>
      [0, 8, 16, 24, 32, 40].flatMap((up) => [
        place(g, size, words, -off, 'end', y - up, cost + up * 0.02, figure),
        place(g, size, words, off, 'start', y - up, cost + up * 0.02 + 0.1, figure),
      ]);
    // Alone over its own plot, where the sheet leaves the room.
    const tip = size === 'full' ? [place(g, size, [name], 0, 'middle', g.topY - 3, g.pitch < 100 ? -1 : 2)] : [];
    return [...tip, ...at([name], 0), ...(size === 'hero' ? at([name], 3, 22) : []), ...at([], 6, 22)];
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
/** Baselines of the captions. Where there is room under the ground, the lower ones start below two lines of the upper. */
const ROWS = [52, 66, 80, 94] as const;
const LEADING = 14;
/** Between two answers on one row: more than a space, so that they never read as one. */
const GAP = 13;
/** The widest a caption may be, in plots: it ends well before the middle of the next one, or it reads as a shared title. */
const REACH = 1.75;

const longest = (lines: readonly string[]) => Math.max(...lines.map((s) => [...s].length));

/** Every way to break a text on two lines: at a space, or after a hyphen inside a long name. */
const halves = (s: string): string[][] =>
  [...s.matchAll(/ |(?<=\p{L}{3}-)(?=\p{L}{3})/gu)].map((m) => [s.slice(0, m.index), s.slice(m.index + m[0].length)]);

/**
 * The answers below the plots, on one line or two. Next to another long one an answer moves down a row, or, on narrow
 * sheets, below both lines of its neighbour, with a line up to its plot. So it is read in full wherever there is room,
 * and never spreads across the plots beside it. Only what still does not fit is cut.
 */
export function placeCaptions(l: SkylineLayout, texts: ReadonlyArray<string | null>): Array<Caption | null> {
  if (l.size !== 'full') return texts.map(() => null);
  const ch = l.type * CH;
  const sheet = sheetEdge(l);
  // The axis stands on the ground line; below it the row is free up to the title block.
  const right = Math.min(l.w - 2, l.axisX + 24);
  type Option = { c: Caption | null; cost: number };
  const rows = ROWS.filter((y) => y + 6 <= l.below);
  const make = (i: number, lines: string[], row: number, cost: number): Option => {
    const half = (longest(lines) * ch) / 2;
    const x = l.cx[i]!;
    const y = rows[row]!;
    const box = {
      x0: x - half,
      x1: x + half,
      y0: l.groundY + y - 10,
      y1: l.groundY + y + (lines.length - 1) * LEADING + 3,
    };
    const over = Math.max(0, sheet.x0 - box.x0) + Math.max(0, box.x1 - right);
    return { c: { lines, y, box }, cost: cost + (over > 0 ? 1e3 + over : 0) };
  };
  const options = texts.map((raw, i): Option[] => {
    const text = raw?.trim().replace(/\s+/g, ' ');
    if (!text) return [{ c: null, cost: 0 }];
    const n = [...text].length;
    const reach = Math.floor((l.P * REACH) / ch);
    const last = rows.length - 1;
    const out: Option[] = [];
    // A line that reaches over its neighbours' plots goes to the second row first.
    if (n <= reach) out.push(make(i, [text], 0, n * ch + GAP > l.P ? 3 : 0), make(i, [text], 1, 2));
    if (n <= reach && last > 1) out.push(make(i, [text], 2, 2.5));
    const deep = (lines: string[], cost: number) => {
      out.push(make(i, lines, 0, cost));
      if (last > 1) out.push(make(i, lines, 2, cost + 2));
    };
    for (const two of halves(text)
      .sort((a, b) => longest(a) - longest(b))
      .slice(0, 2))
      if (longest(two) <= reach) deep(two, 1 + longest(two) * 0.01);
    // What a plot offers alone, with half of its neighbours' room, up to the edge of the sheet, and as much as it may take.
    const edge = 2 * Math.min(l.cx[i]! - sheet.x0, right - l.cx[i]!);
    const widths = [l.P - GAP, l.P * 1.5 - GAP, Math.min(edge, l.P * REACH), l.P * REACH];
    for (const max of widths.map((w) => Math.max(4, Math.floor(w / ch)))) {
      const cost = 34 - (max * ch) / l.P;
      if (n > max) {
        const cut = [shortCaption(text, max)];
        out.push(make(i, cut, 1, cost), make(i, cut, 0, cost + 2));
      }
      const cut = twoLines(text, max);
      if (cut) deep(cut, cost - 4);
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

/** Two lines of `max` characters, the first one as full as it gets, the second one cut. */
function twoLines(s: string, max: number): string[] | null {
  const full = halves(s)
    .filter(([first]) => [...first!].length <= max)
    .at(-1);
  return full ? [full[0]!, shortCaption(full[1]!, max)] : null;
}
