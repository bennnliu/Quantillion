import { PROFIT_PER_FLOOR, TIERS, type TierId } from '@quantillion/shared';
import { type InkPath, Pen } from './pen';
import { clamp, pick, type Rng, range, stream } from './rng';

export type Lod = 1 | 2 | 3;
/** Height of the Fat Tail spire above its roof, in dollars of the axis. It never counts. */
export const SPIRE_RISE = 190;
/** Lifts of open scaffold above a Crowded Trade tower. A tier cue, never a score. */
export const SCAFFOLD_LIFTS = 3;
/** Height of one lift in storeys. Not a whole storey, so the scaffold never stops on the $300 datum. */
export const LIFT = 0.6;

export interface Mass {
  role: 'block' | 'podium' | 'shaft' | 'crown';
  /** Local x, 0 = plot centre-line. */
  x0: number;
  x1: number;
  /** Storeys, 0 = ground. */
  f0: number;
  f1: number;
  bays: number;
  /** Oblique depth of the side face. dy is negative (up). */
  dx: number;
  dy: number;
}

/**
 * How the brush filled one pane.
 * `cut` is a strip left dry: a half-plane a*x + b*y + c < 0, from the pane's top-left corner, px.
 * `right` and `up`: wet paint ran over that edge into the next pane.
 */
export interface Brush {
  cut: readonly [number, number, number] | null;
  right: boolean;
  up: boolean;
}

export type PaneKind = 0 | 1 | 2 | 3;
export const PANE_NORMAL = 0;
export const PANE_DRY = 1;
export const PANE_DARK = 2;
export const PANE_LIT = 3;

/** Glazing of one mass. Row 0 is the lowest storey. Local coordinates, y up is negative. */
export interface Glazing {
  mass: Mass;
  xs: number[];
  ys: number[];
  /** Height of the opaque slab edge at the top of every storey. */
  slab: number;
  tone: number[];
  kind: PaneKind[];
  brush: Brush[];
}

/** Share of panes left as near-white paper. */
export const DRY_SHARE = 0.12;

export interface TowerGeometry {
  tier: TierId;
  seed: string;
  u: number;
  pitch: number;
  lod: Lod;
  storeys: number;
  /** Exactly -profit * u. */
  roofY: number;
  /** Highest drawn point including scaffold, plant and spire. */
  topY: number;
  masses: Mass[];
  glazing: Glazing[];
  ink: InkPath[];
  /** Outer half-widths of the drawing without overshoot. */
  left: number;
  right: number;
  /** Stone door frame of the pavilion: the wash leaves it white. */
  portal: Portal | null;
  /** x of the dimension line. */
  dimX: number;
}

export interface TowerInput {
  tier: TierId;
  seed: string;
  /** Pixels per dollar. */
  u: number;
  /** Plot pitch in px. */
  pitch: number;
  lod: Lod;
}

export interface Portal {
  x0: number;
  x1: number;
  ht: number;
}

const depth = (w: number, P: number) => {
  const cap = Math.min(24, P * 0.165);
  return { dx: Math.min(cap, w * 0.34), dy: -Math.min(cap * 0.55, w * 0.19) };
};

/** Pure massing: which boxes, how wide, how many bays. */
export function massing(tier: TierId, seed: string, P: number, h = 16): Mass[] {
  const r = stream(seed, 1);
  // Panes stay close to square when storeys are low, and never get narrower than a pen can draw.
  const box = (role: Mass['role'], w: number, f0: number, f1: number, bays: number, shift = 0): Mass => ({
    role,
    x0: shift - w / 2,
    x1: shift + w / 2,
    f0,
    f1,
    bays: Math.max(2, Math.min(Math.max(bays, Math.round(w / (h * 1.15))), Math.floor(w / 5.6))),
    ...depth(w, P),
  });
  const k = range(r, 0.96, 1.04);
  const sh = (a: number) => range(r, -a, a) * P;
  switch (tier) {
    case 'none':
      return [];
    case 'consensus':
      return [box('block', 0.71 * P, 0, 2, pick(r, [6, 6, 7]))];
    case 'crowded':
      return [box('block', 0.51 * P * k, 0, 3, pick(r, [4, 4, 5]))];
    case 'offindex':
      return [box('block', 0.6 * P * k, 0, 6, pick(r, [5, 5, 6]), sh(0.012))];
    case 'edge': {
      const s = sh(0.045);
      const w = 0.51 * P * k;
      const up = w * range(r, 0.72, 0.84);
      const lean = pick(r, [-1, 1, 0]);
      return [
        box('podium', 0.71 * P, 0, 2, pick(r, [6, 7])),
        box('shaft', w, 2, 9, 5, s),
        box('crown', up, 9, 12, 4, s + (lean * (w - up)) / 2),
      ];
    }
    case 'darkpool': {
      const s = sh(0.04);
      const w = 0.49 * P * k;
      const up = 0.37 * P;
      const lean = pick(r, [-1, 1, 0.4]);
      return [
        box('podium', 0.69 * P, 0, 2, pick(r, [6, 7])),
        box('shaft', w, 2, 13, 5, s),
        box('crown', up, 13, 17, 4, s + (lean * (w - up)) / 2),
      ];
    }
    case 'fattail':
      return [
        box('podium', 0.66 * P, 0, 2, pick(r, [6, 7]), sh(0.02)),
        box('shaft', 0.46 * P, 2, 14, 5),
        box('crown', 0.39 * P, 14, 16, 4),
        box('crown', 0.3 * P, 16, 18, 3),
        box('crown', 0.21 * P, 18, 20, 3),
      ];
  }
}

function glaze(tier: TierId, seed: string, masses: Mass[], h: number, lod: Lod): Glazing[] {
  const r = stream(seed, 2);
  const slab = lod === 1 ? 1 : clamp(h * 0.17, 1.4, 2.9);
  // A deep pool of pigment somewhere on the façade, light falling from the top left.
  const hx = range(r, 0.45, 0.85);
  const hy = range(r, 0.3, 0.6);
  const top = Math.max(1, ...masses.map((m) => m.f1));
  const darkShare =
    tier === 'darkpool' ? 0.36 : tier === 'fattail' ? 0.16 : tier === 'edge' ? 0.12 : tier === 'offindex' ? 0.07 : 0;
  const out: Glazing[] = masses.map((m) => {
    const w = m.x1 - m.x0;
    const xs: number[] = [];
    for (let i = 0; i <= m.bays; i++) xs.push(m.x0 + (w * i) / m.bays);
    const ys: number[] = [];
    for (let fl = m.f0; fl <= m.f1; fl++) ys.push(-fl * h || 0);
    const tone: number[] = [];
    const kind: PaneKind[] = [];
    // A run of dark panes reads as a reflection; single random ones read as noise.
    const phase = r() * 10;
    for (let fl = m.f0; fl < m.f1; fl++) {
      for (let b = 0; b < m.bays; b++) {
        const px = (b + 0.5) / m.bays;
        const py = (fl + 0.5) / top;
        const pool = Math.exp(-((px - hx) ** 2) / 0.12 - (py - hy) ** 2 / 0.09);
        const n = Math.sin(fl * 0.9 + phase + b * 1.7) * 0.5 + 0.5;
        tone.push(clamp(0.2 + 0.52 * pool + 0.3 * r() + 0.12 * n - 0.16 * py, 0, 1));
        const q = r();
        const wantDark = darkShare > 0 && q < darkShare * (0.55 + 0.95 * n);
        kind.push(wantDark ? PANE_DARK : PANE_NORMAL);
      }
    }
    return { mass: m, xs, ys, slab, tone, kind, brush: brushwork(seed, m, h) };
  });
  leaveDry(out, seed, top);
  if (tier === 'darkpool') ensureDark(out, 0.32, r);
  if (tier === 'fattail') {
    // Lit windows, clustered high in the shaft and crown.
    const all: Array<[Glazing, number]> = [];
    for (const g of out) {
      if (g.mass.role === 'podium') continue;
      g.kind.forEach((k, i) => {
        if (k === PANE_DRY) return;
        const fl = g.mass.f0 + Math.floor(i / g.mass.bays);
        if (fl >= 7) all.push([g, i]);
      });
    }
    const count = 6 + Math.floor(r() * 4);
    for (let i = 0; i < count && all.length; i++) {
      const [g, j] = all.splice(Math.floor(r() * all.length), 1)[0]!;
      g.kind[j] = PANE_LIT;
    }
  }
  return out;
}

/** Seeded gaps and runs, pane by pane. */
function brushwork(seed: string, m: Mass, h: number): Brush[] {
  const r = stream(seed, 20 + m.f0);
  const bw = (m.x1 - m.x0) / m.bays;
  const k = clamp(Math.min(bw, h) / 15, 0.3, 1.8);
  return Array.from({ length: m.bays * (m.f1 - m.f0) }, (_, i) => {
    const q = r();
    const w = range(r, 0.6, 2.3) * k;
    const slope = range(r, 0.02, 0.15) * (r() < 0.5 ? 1 : -1);
    let cut: Brush['cut'] = null;
    if (q < 0.09) cut = [1, slope, -w];
    else if (q < 0.18) cut = [-1, slope, bw - w];
    else if (q < 0.25) cut = [slope, 1, -w];
    else if (q < 0.29) cut = [slope, -1, h * 0.86 - w];
    else if (q < 0.36) {
      // A corner the brush never reached.
      const c = range(r, 2.4, 5.4) * k;
      const lean = range(r, 0.6, 1.5);
      cut = r() < 0.5 ? [1, lean, -c] : [-1, lean, bw - c];
    }
    const last = i % m.bays === m.bays - 1;
    return { cut, right: !last && r() < 0.36, up: i < m.bays * (m.f1 - m.f0 - 1) && r() < 0.24 };
  });
}

/** Leaves about one pane in eight as bare paper: loose clusters, more of them higher up where the light falls. */
function leaveDry(gs: Glazing[], seed: string, top: number) {
  const r = stream(seed, 8);
  const seeds = Array.from({ length: 3 + Math.floor(r() * 2) }, () => ({ x: r(), y: 1 - r() ** 1.7 * 0.85 }));
  const all: Array<{ g: Glazing; i: number; v: number }> = [];
  for (const g of gs) {
    const m = g.mass;
    g.kind.forEach((_, i) => {
      const x = ((i % m.bays) + 0.5) / m.bays;
      const y = (m.f0 + Math.floor(i / m.bays) + 0.5) / top;
      const near = Math.min(...seeds.map((s) => Math.hypot((x - s.x) * 0.55, (y - s.y) * Math.max(1, top / 9))));
      all.push({ g, i, v: near - 0.12 * y + r() * 0.55 });
    });
  }
  all.sort((a, b) => a.v - b.v);
  let left = Math.max(1, Math.round(all.length * DRY_SHARE));
  const used = new Map<Glazing, number>();
  for (const { g, i } of all) {
    if (left === 0) break;
    // No stage goes blank: at most a third of its panes.
    const n = used.get(g) ?? 0;
    if (n >= Math.ceil(g.kind.length * 0.3)) continue;
    used.set(g, n + 1);
    g.kind[i] = PANE_DRY;
    left--;
  }
}

function portalOf(seed: string, m: Mass, h: number): Portal {
  const r = stream(seed, 6);
  const bw = (m.x1 - m.x0) / m.bays;
  const x0 = m.x0 + bw * (r() < 0.5 ? 1 : Math.max(1, m.bays - 3)) - 0.5;
  return { x0, x1: x0 + bw * 1.62, ht: h * 1.3 };
}

function ensureDark(gs: Glazing[], share: number, r: Rng) {
  const total = gs.reduce((n, g) => n + g.kind.length, 0);
  let dark = gs.reduce((n, g) => n + g.kind.filter((k) => k === PANE_DARK).length, 0);
  let guard = 2000;
  while (dark < share * total && guard-- > 0) {
    const g = pick(r, gs);
    const i = Math.floor(r() * g.kind.length);
    if (g.kind[i] === PANE_NORMAL) {
      g.kind[i] = PANE_DARK;
      dark++;
    }
  }
}

export function towerGeometry(input: TowerInput): TowerGeometry {
  const { tier, seed, u, pitch: P, lod } = input;
  const h = PROFIT_PER_FLOOR * u;
  const def = TIERS[tier];
  const roofY = -def.profit * u || 0;
  const masses = massing(tier, seed, P, h);
  const glazing = glaze(tier, seed, masses, h, lod);
  const pen = new Pen(stream(seed, 3), clamp(0.3 + (0.7 * h) / 14.5, 0.3, 1), def.floors > 12 ? 2 : 1);
  const base: TowerGeometry = {
    tier,
    seed,
    u,
    pitch: P,
    lod,
    storeys: def.floors,
    roofY,
    topY: roofY,
    masses,
    glazing,
    ink: [],
    left: masses.length ? Math.min(...masses.map((m) => m.x0)) : -0.3 * P,
    right: masses.length ? Math.max(...masses.map((m) => m.x1 + m.dx)) : 0.3 * P,
    portal: tier === 'consensus' && lod > 1 ? portalOf(seed, masses[0]!, h) : null,
    dimX: 0,
  };
  if (tier === 'none') drawVacant(pen, P, lod);
  else {
    construction(pen, base, h);
    for (const [i, m] of masses.entries()) drawMass(pen, base, m, glazing[i]!, masses[i + 1], h);
    if (tier === 'consensus') pavilion(pen, base, h);
    if (tier === 'crowded') base.topY = scaffold(pen, base, h);
    if (tier === 'offindex') base.topY = lowrise(pen, base, h);
    if (tier === 'edge' || tier === 'darkpool') base.topY = plant(pen, base, h);
    if (tier === 'fattail') base.topY = spire(pen, base);
    entrance(pen, base, h);
  }
  const crown = masses[masses.length - 1];
  if (crown) base.topY = Math.min(base.topY, roofY + crown.dy);
  base.dimX = base.left - (lod === 3 ? 13 : 9);
  base.ink = [...pen.groups.values()];
  return base;
}

/* ---------- parts ---------- */

function drawVacant(p: Pen, P: number, lod: Lod) {
  const w = 0.6 * P;
  const dx = Math.min(24, w * 0.3);
  const dy = -dx * 0.55;
  const a = -w / 2;
  const b = w / 2;
  const dash = (x0: number, y0: number, x1: number, y1: number) => {
    const L = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.max(2, Math.round(L / 8));
    for (let i = 0; i < n; i++) {
      const t0 = i / n;
      const t1 = (i + 0.6) / n;
      p.seg('L2', 0, 1, x0 + (x1 - x0) * t0, y0 + (y1 - y0) * t0, x0 + (x1 - x0) * t1, y0 + (y1 - y0) * t1);
    }
  };
  dash(a, 0, b, 0);
  dash(b, 0, b + dx, dy);
  dash(b + dx, dy, a + dx, dy);
  dash(a + dx, dy, a, 0);
  p.line('C', 0, 2, a - 6, 2, b + dx + 6, dy - 2, 1);
  p.line('C', 0, 2, a + dx - 6, dy - 1, b + 6, 1, 1);
  // Survey stakes with a whipped top.
  for (const [x, y] of [
    [a, 0],
    [b, 0],
    [b + dx, dy],
    [a + dx, dy],
  ] as const) {
    p.edge(0, 1, x, y + 3, x + range(p.r, -0.6, 0.6), y - (lod === 1 ? 6 : 10), 0.2, lod > 1);
    if (lod > 1) p.seg('L2', 1, 2, x - 2.2, y - 7, x + 2.4, y - 8);
  }
  if (lod === 1) {
    // Too small for a sign: the plot is struck out.
    for (const k of [-1, 1]) p.edge(0, 1, -5.5 * k, -10.5, 5.5 * k, -1.5, 0.1);
  }
  // Doji tick on the centre-line at ground.
  p.edge(1, 2, -8, 0, 8, 0, 0.3);
}

function construction(p: Pen, g: TowerGeometry, h: number) {
  if (g.lod === 1) return;
  const r = p.r;
  const main = g.masses.length > 1 ? g.masses[1]! : g.masses[0]!;
  const topM = g.masses[g.masses.length - 1]!;
  const topY = g.roofY;
  const n = g.storeys;
  // Run past the mass on tall towers; the pen shortens overshoot on small drawings, so undo that here.
  const ext = () => (n >= 6 ? range(r, 12, g.lod === 3 ? 28 : 18) : range(r, 7, 14)) / p.k;
  // Setting-out verticals through the main shaft and the top stage.
  for (const x of [main.x0, main.x1, main.x1 + main.dx])
    p.seg('C', 0, n, x, 9, x + range(r, -0.5, 0.5), topY, 0, ext(), 0.6);
  if (topM !== main && g.tier !== 'fattail')
    for (const x of [topM.x0, topM.x1]) p.seg('C', 0, n, x, -main.f0 * h, x, topY, 6, ext(), 0.6);
  // Roof and setback levels, run past both sides.
  for (const m of g.masses) p.seg('C', m.f1 - 1, m.f1, m.x0, -m.f1 * h, m.x1 + m.dx, -m.f1 * h, ext(), ext(), 0.5);
  // The back of the box, seen through the glass.
  for (const m of g.masses) {
    if (m.role === 'crown' && g.tier === 'fattail') continue;
    const x = m.x0 + m.dx;
    p.seg('C', m.f0, m.f1, x, -m.f0 * h + m.dy, x, -m.f1 * h + m.dy, 3, 8, 0.5);
    p.seg('C', m.f0, m.f0 + 1, m.x0, -m.f0 * h, x, -m.f0 * h + m.dy, 3, 6, 0);
    if (g.lod === 3)
      for (let fl = m.f0 + 2; fl < m.f1; fl += 3)
        p.seg('C', fl, fl + 1, x, -fl * h + m.dy, m.x1 + m.dx, -fl * h + m.dy, 2, 5, 0.4);
  }
  // Proportioning diagonals.
  if (g.storeys >= 6 && g.lod === 3) {
    const y0 = -main.f0 * h;
    const y1 = -main.f1 * h;
    p.seg('C', main.f0, main.f1, main.x0, y0, main.x1, y1, ext() * 0.6, ext(), 0.5);
    if (r() < 0.5) p.seg('C', main.f0, main.f1, main.x1, y0, main.x0, y1, 6, ext(), 0.5);
  }
}

function drawMass(p: Pen, g: TowerGeometry, m: Mass, gl: Glazing, above: Mass | undefined, h: number) {
  const { lod, tier } = g;
  const r = p.r;
  const y0 = -m.f0 * h || 0;
  const y1 = -m.f1 * h;
  const sx = m.x1 + m.dx;
  const pav = tier === 'consensus';
  const s = m.f0;
  const e = m.f1;

  /* Outline. The front roof line is the score: exactly at y1. */
  if (!pav) {
    p.edge(s, e, m.x0, y0, m.x0, y1);
    p.edge(s, e, m.x1, y0, m.x1, y1);
    p.edge(e - 1, e, m.x0, y1, m.x1, y1);
    p.edge(s, e, sx, y0 + m.dy, sx, y1 + m.dy, 0.7);
    p.edge(e - 1, e, m.x1, y1, sx, y1 + m.dy, 0.7);
    if (above) {
      const uy = y1 + m.dy;
      const f = Math.min(1, m.dx / Math.max(1, m.dx));
      if (above.x0 > m.x0 + 3) {
        const cut = Math.min(m.x0 + m.dx, above.x0);
        p.seg('L2', e - 1, e, m.x0, y1, cut, y1 + (m.dy * (cut - m.x0)) / m.dx, 2, 2);
        if (above.x0 > m.x0 + m.dx + 2) p.edge(e - 1, e, m.x0 + m.dx, uy, above.x0, uy, 0.4 * f);
      }
      const hide = above.x1 + above.dx * Math.min(1, m.dy / above.dy);
      if (sx > hide + 2) p.edge(e - 1, e, hide, uy, sx, uy, 0.5);
    } else {
      p.edge(e - 1, e, m.x0, y1, m.x0 + m.dx, y1 + m.dy, 0.5, lod > 1);
      p.edge(e - 1, e, m.x0 + m.dx, y1 + m.dy, sx, y1 + m.dy, 0.6);
    }
  }
  if (lod === 1) {
    for (let fl = m.f0 + 2; fl < m.f1; fl += 2) p.line('L2', fl - 1, fl, m.x0, -fl * h, m.x1, -fl * h, 0.1);
    if (tier === 'darkpool') p.hatch('H', s, e, m.x0, y1, m.x1, y0, 4, 1);
    return;
  }

  /* Structure: slab edges and mullions. */
  const slab = gl.slab;
  const gTop = pav ? y1 + pavSlab(h) : y1;
  for (let fl = m.f0 + 1; fl <= m.f1; fl++) {
    const y = -fl * h;
    const hor = (cls: 'L1' | 'L2' | 'L3', yy: number, q: number) => {
      const o = g.portal;
      if (o && yy > -o.ht) {
        p.line(cls, fl - 1, fl, m.x0, yy, o.x0 - 1, yy, 0);
        p.line(cls, fl - 1, fl, o.x1 + 4, yy, m.x1, yy, q);
      } else p.line(cls, fl - 1, fl, m.x0, yy, m.x1, yy, q);
    };
    // Compact: Off-Index is all floors, Edge is all piers, so the two never look alike.
    if (fl < m.f1) hor(lod === 2 && tier === 'offindex' ? 'L1' : lod === 2 && tier === 'edge' ? 'L3' : 'L2', y, 0.3);
    if (!pav || fl < m.f1) {
      hor(lod === 3 ? 'L2' : 'L3', y + slab, 0.15);
      if (fl < m.f1 || lod === 3) p.line(fl < m.f1 ? 'L2' : 'L3', fl - 1, fl, m.x1, y, sx, y + m.dy, 0.15);
      if (lod === 3) p.line('L3', fl - 1, fl, m.x1, y + slab, sx, y + slab + m.dy, 0.1);
    }
  }
  const open = tier === 'offindex' && m.f0 === 0;
  gl.xs.forEach((x, i) => {
    if (i === 0 || i === gl.xs.length - 1) return;
    const o = g.portal;
    if (o && x > o.x0 - 1.5 && x < o.x1 + 4.5) {
      p.line('L2', s, e, x - 0.55, -o.ht - 2.5, x, gTop, 0);
      return;
    }
    if (lod === 2 && tier === 'offindex' && i % 2 === 0) return;
    p.line(
      lod === 2 && tier === 'edge' ? 'L1' : 'L2',
      s,
      e,
      x - 0.55,
      open ? y0 - h : y0,
      x + range(r, -0.4, 0.4),
      gTop,
    );
    // Second line of the mullion: the white strip between the two is what makes it read as glass in a frame.
    if (lod === 3) p.line('L3', s, e, x + 1.05, open ? y0 - h : y0, x + 1.05 + range(r, -0.3, 0.3), gTop, 0.12);
  });
  const sb = m.dx > 13 ? 3 : 2;
  for (let i = 1; i < sb; i++) {
    const t = i / sb;
    p.line('L3', s, e, m.x1 + m.dx * t, y0 + m.dy * t, m.x1 + m.dx * t, gTop + m.dy * t, 0.2);
  }

  /* Detail: transoms, half bays, glints, shadow under every slab. */
  if (lod === 3) {
    for (let fl = m.f0; fl < m.f1; fl++) {
      const top = Math.max(gTop, -(fl + 1) * h + slab);
      const bot = -fl * h || 0;
      const ph = bot - top;
      if (ph < 5) continue;
      if (!pav && r() < 0.8)
        p.line('L3', fl, fl + 1, m.x0, top + ph * 0.36, m.x1, top + ph * 0.36 + range(r, -0.4, 0.4), 0.2);
      for (let b = 0; b < m.bays; b++) {
        const xa = gl.xs[b]! + 1.2;
        const xb = gl.xs[b + 1]! - 0.8;
        const kind = gl.kind[(fl - m.f0) * m.bays + b];
        if (g.portal && xb > g.portal.x0 && xa < g.portal.x1 + 4) continue;
        if (r() < 0.34 && kind !== PANE_LIT) {
          const xm = (xa + xb) / 2;
          p.line('L3', fl, fl + 1, xm, top, xm, bot, 0.1);
        }
        if (r() < 0.12 && kind !== PANE_DARK) {
          // Glint: two short parallel strokes.
          const gx = xa + (xb - xa) * range(r, 0.15, 0.45);
          const gl2 = Math.min(ph * 0.5, 6);
          p.seg('L3', fl, fl + 1, gx, top + ph * 0.85, gx + gl2, top + ph * 0.85 - gl2);
          p.seg('L3', fl, fl + 1, gx + 2.4, top + ph * 0.85, gx + 2.4 + gl2 * 0.7, top + ph * 0.85 - gl2 * 0.7);
        }
      }
      // Slab shadow: a broken run of tiny ticks.
      const from = m.x0 + (m.x1 - m.x0) * r() * 0.5;
      const to = Math.min(m.x1, from + (m.x1 - m.x0) * range(r, 0.3, 0.7));
      if (!pav)
        for (let x = from; x < to; x += range(r, 1.7, 2.6)) p.seg('H', fl, fl + 1, x, top + 2.6, x + 2.2, top + 0.2);
    }
  }

  /* Dark panes: hatched, then crossed. */
  gl.kind.forEach((k, i) => {
    if (k !== PANE_DARK) return;
    const row = Math.floor(i / m.bays);
    const b = i % m.bays;
    const fl = m.f0 + row;
    const xa = gl.xs[b]! + 1.1;
    const xb = gl.xs[b + 1]! - 0.6;
    const top = -(fl + 1) * h + slab + 0.6;
    const bot = -fl * h - 0.4;
    p.hatch('H', fl, fl + 1, xa, top, xb, bot, lod === 3 ? 2.5 : 2.9, 1);
    if (lod === 3 || tier === 'darkpool') p.hatch('H', fl, fl + 1, xa, top, xb, bot, lod === 3 ? 3 : 3.6, -1);
  });

  /* Side face: raked hatching, denser on darker towers. */
  const gap = tier === 'darkpool' ? 2.6 : tier === 'fattail' ? 2.9 : tier === 'consensus' ? 3.6 : 3.2;
  const rise = m.dx * 1.15 + m.dy;
  for (let y = gTop - rise; y < y0 + 2; y += gap * range(r, 0.8, 1.22)) {
    if (r() < 0.05) continue;
    // Param along the face: at t the sheared height is y0' - rise * t.
    let t0 = 0;
    let t1 = 1;
    const a = y + rise;
    if (a > y0) t0 = (a - y0) / rise;
    if (a - rise < gTop) t1 = (a - gTop) / rise;
    if (t1 - t0 < 0.08) continue;
    t0 += range(r, -0.03, 0.05);
    t1 += range(r, -0.09, 0.05);
    const px = (t: number) => m.x1 + m.dx * t;
    const py = (t: number) => a - rise * t + m.dy * t;
    const fl = clamp(Math.floor(-y / h), m.f0, m.f1 - 1);
    p.seg('S', fl, fl + 1, px(t0), py(t0), px(t1), py(t1), 0, 0, 0.25);
  }
  if (tier === 'darkpool') {
    for (let y = y1 + 3; y < y0; y += 4.2 * range(r, 0.8, 1.2)) {
      const fl = clamp(Math.floor(-y / h), m.f0, m.f1 - 1);
      p.seg('S', fl, fl + 1, m.x1 + 0.5, y, sx - 0.5, Math.min(y + m.dy + 9, y0 + m.dy), 0, 0, 0.25);
    }
  }
  // Compact Dark Pool: louvred plant floors, three dark bands.
  if (lod === 2 && tier === 'darkpool' && m.role !== 'podium')
    for (const fl of m.role === 'shaft' ? [5, 10] : [15])
      for (let y = -fl * h - 1; y > -(fl + 1) * h + 0.6; y -= 1.9) p.seg('L1', fl, fl + 1, m.x0, y, m.x1, y, 0, 0, 0.1);
  if (m.f0 === 0) groundShadow(p, m, h * m.f1, lod);
  // Shadow thrown on the roof of the mass below.
  if (m.f0 > 0 && lod === 3) p.hatch('H', s, s + 1, m.x1 + 2, y0 + m.dy + 1, sx + 5, y0 - 1, 2.6, 1);
}

/** Base line of the side face and the shadow the block throws across the ground, in loose strokes. */
function groundShadow(p: Pen, m: Mass, tall: number, lod: Lod) {
  const r = p.r;
  p.edge(0, 1, m.x1, 0, m.x1 + m.dx, m.dy, 0.5, false);
  const reach = Math.min(26, 10 + tall * 0.25) * (lod === 3 ? 1 : 0.7);
  for (let t = 0.04; t < 1; t += (lod === 3 ? 0.13 : 0.2) * range(r, 0.8, 1.2)) {
    const x = m.x1 + m.dx * t + 1.5;
    const y = m.dy * t;
    p.seg('S', 0, 1, x, y, x + reach * range(r, 0.72, 1.08) * (0.55 + 0.45 * t), y + range(r, -0.3, 0.4), 0, 0, 0.3);
  }
}

export const pavSlab = (h: number) => clamp(h * 0.36, 3, 6);

function pavilion(p: Pen, g: TowerGeometry, h: number) {
  const m = g.masses[0]!;
  const r = p.r;
  const y = g.roofY;
  const t = pavSlab(h);
  const o = 6;
  const a = m.x0 - o + 3;
  const b = m.x1 + o - 3;
  const dx = m.dx;
  const dy = m.dy;
  // Slab roof: long, thin, floating.
  p.edge(1, 2, a, y, b, y, 1.1);
  p.edge(1, 2, a, y + t, b, y + t, 0.7);
  p.edge(1, 2, a, y, a, y + t, 0.35);
  p.edge(1, 2, b, y, b, y + t, 0.35);
  p.edge(1, 2, b, y, b + dx, y + dy, 0.7);
  p.edge(1, 2, b + dx, y + dy, b + dx, y + dy + t, 0.35);
  p.edge(1, 2, a, y, a + dx, y + dy, 0.6);
  p.edge(1, 2, a + dx, y + dy, b + dx, y + dy, 0.8);
  if (g.lod === 1) {
    // The slab is the whole building at this size: draw it as one solid bar.
    for (const q of [0.6, 1.5]) p.seg('L1', 1, 2, a, y + q, b, y + q, 1, 1, 0.2);
    p.edge(0, 1, m.x0, 0, m.x0, y + t, 0.4);
    p.edge(0, 1, m.x1, 0, m.x1, y + t, 0.4);
    return;
  }
  p.seg('L2', 1, 2, b, y + t, b + dx, y + dy + t, 1, 2);
  p.seg('L3', 1, 2, a, y + t * 0.45, b, y + t * 0.45, 2, 2);
  // Shadow the slab throws on the glass.
  for (let x = m.x0 + 1; x < m.x1; x += range(r, 1.7, 2.5))
    p.seg('H', 1, 2, x, y + t + range(r, 3.2, 5), x + 3, y + t + 0.3);
  // Roof light and paving joints on the slab.
  const w = m.x1 - m.x0;
  const q = m.x0 + w * range(r, 0.52, 0.66);
  const k = 0.45;
  p.seg('L2', 1, 2, q, y + dy * k, q + w * 0.17, y + dy * k, 1, 2);
  p.seg('L2', 1, 2, q, y + dy * k, q, y + dy * k - 3.4, 1, 1);
  p.seg('L2', 1, 2, q, y + dy * k - 3.4, q + w * 0.17, y + dy * k - 3.4, 2, 2);
  p.seg('L2', 1, 2, q + w * 0.17, y + dy * k, q + w * 0.17, y + dy * k - 3.4, 1, 1);
  // Corner posts carry the slab outside the glass line.
  for (const x of [m.x0, m.x1]) {
    p.edge(0, 2, x, 0, x, y + t, 0.35);
    p.seg('L2', 0, 2, x + (x < 0 ? 2.2 : -2.2), 0, x + (x < 0 ? 2.2 : -2.2), y + t, 0, 0);
  }
  p.edge(0, 2, m.x1 + dx, dy, m.x1 + dx, y + t + dy, 0.35);
  // Plinth, two shallow steps running past the glass.
  p.seg('L2', 0, 1, a - 7, -1.9, b + dx * 0.5, -1.9, 3, 5);
  p.seg('L3', 0, 1, a - 11, 1.8, b + dx * 0.7, 1.8, 3, 5);
}

function scaffold(p: Pen, g: TowerGeometry, h: number): number {
  const m = g.masses[0]!;
  const r = p.r;
  const f0 = 3;
  const f1 = f0 + SCAFFOLD_LIFTS;
  const at = (f: number) => -(f0 + (f - f0) * LIFT) * h;
  const top = at(f1);
  const base = -f0 * h;
  if (g.lod === 1) {
    for (const x of [m.x0, 0, m.x1]) p.seg('P', f0, f1, x, base, x, top, 0, 4, 0.3);
    for (let f = f0 + 1; f <= f1; f++) p.seg('P', f - 1, f, m.x0, at(f), m.x1, at(f), 3, 3, 0.3);
    p.seg('P', f0, f1, m.x0, base, m.x1, top, 0, 0, 0.3);
    return top;
  }
  const n = m.bays;
  const xs = Array.from({ length: n + 1 }, (_, i) => m.x0 + ((m.x1 - m.x0) * i) / n);
  // The top lift has only been started: it covers part of the bays, from one side.
  const part = clamp(Math.round(n * range(r, 0.45, 0.7)), 1, n - 1);
  const fromLeft = r() < 0.5;
  const upper = (i: number) => (fromLeft ? i <= part : i >= n - part);
  const topAt = (i: number) => (upper(i) ? top : at(f1 - 1));
  // Standards, each running to its own height.
  xs.forEach((x, i) => {
    const up = range(r, 2, 8) * (g.lod === 3 ? 1 : 0.6);
    p.seg('P', f0, f1, x, base + 3, x + range(r, -0.8, 0.8), topAt(i) - up, 0, 0, 0.7);
    if (i % 2 === 0)
      p.seg('P', f0, f1, x + 1.3, base, x + 1.3 + range(r, -0.6, 0.6), topAt(i) - up + range(r, 2, 6), 0, 0, 0.6);
  });
  // Back row.
  for (const i of [0, n]) {
    const x = xs[i]! + m.dx;
    p.seg('P', f0, f1, x, base + m.dy, x, topAt(i) + m.dy, 2, range(r, 3, 6), 0.6);
  }
  for (let f = f0 + 1; f <= f1; f++) {
    const y = at(f);
    const a = f === f1 && !fromLeft ? xs[n - part]! : m.x0;
    const b = f === f1 && fromLeft ? xs[part]! : m.x1;
    p.seg('P', f - 1, f, a, y, b, y, range(r, 4, 9), range(r, 4, 9), 0.7);
    // Boards.
    p.seg('P', f - 1, f, a, y + 1.8, b, y + 1.8, range(r, 1, 6), range(r, 1, 6), 0.5);
    p.seg('P', f - 1, f, a + m.dx, y + m.dy, b + m.dx, y + m.dy, 2, 5, 0.5);
    p.seg('P', f - 1, f, b, y, b + m.dx, y + m.dy, 2, 3, 0);
    p.seg('P', f - 1, f, a, y, a + m.dx, y + m.dy, 2, 3, 0);
    // Guard rail.
    if (g.lod === 3 && f < f1) p.seg('P', f - 1, f, a, y - h * 0.28, b, y - h * 0.28, 1, 1, 0.4);
  }
  // X bracing, two bays by one lift, skipping some.
  for (let f = f0; f < f1; f++) {
    for (let b = 0; b < n; b++) {
      if (f === f1 - 1 && !(upper(b) && upper(b + 1))) continue;
      if ((b + f) % 2 === 0 || r() < 0.2) {
        p.seg('P', f, f + 1, xs[b]!, at(f), xs[b + 1]!, at(f + 1), 1.5, 1.5, 0.4);
        p.seg('P', f, f + 1, xs[b + 1]!, at(f), xs[b]!, at(f + 1), 1.5, 1.5, 0.4);
      }
    }
  }
  // Ladder.
  if (g.lod === 3) {
    const lx = xs[n - 1]! + 3;
    p.seg('P', f0, f1, lx, base, lx + 3, top + h, 2, 2, 0);
    p.seg('P', f0, f1, lx + 3.4, base, lx + 6.4, top + h, 2, 2, 0);
    for (let y = base - 3; y > top + h; y -= 3)
      p.seg('P', f0, f1, lx + (base - y) * 0.1, y, lx + 3.4 + (base - y) * 0.1, y);
    // Starter bars where the next columns would go.
    for (const x of xs)
      for (const o of [-1.4, 0.4, 2])
        p.seg('L3', f0, f0 + 1, x + o, base, x + o + range(r, -0.5, 0.5), base - range(r, 3, 6));
  }
  return top + m.dy * 0.4 - (g.lod === 3 ? 8 : 5);
}

function lowrise(p: Pen, g: TowerGeometry, h: number): number {
  const m = g.masses[0]!;
  const y = g.roofY;
  if (g.lod === 1) return y;
  // Parapet coping, with the roof level behind it.
  p.line('L2', 5, 6, m.x0, y + 4, m.x1, y + 4, 0.8);
  p.line('L3', 5, 6, m.x1, y + 4, m.x1 + m.dx, y + 4 + m.dy, 0.8);
  roofBox(
    p,
    m.x0 + (m.x1 - m.x0) * range(p.r, 0.35, 0.6),
    y + m.dy * 0.5,
    (m.x1 - m.x0) * 0.24,
    Math.min(7, h * 0.5),
    6,
    g.lod,
  );
  // Recessed ground floor: columns and deep shade.
  const w = m.x1 - m.x0;
  for (let i = 0; i <= m.bays; i++) {
    const x = m.x0 + (w * i) / m.bays;
    p.seg('L2', 0, 1, x - 1.3, 0, x - 1.3, -h, 0, 0);
    p.seg('L2', 0, 1, x + 1.3, 0, x + 1.3, -h, 0, 0);
  }
  p.hatch('H', 0, 1, m.x0 + 2, -h + 0.5, m.x1 - 2, -1, g.lod === 3 ? 2.7 : 3.2, 1);
  return y - 14;
}

/** Small louvred box standing behind a roof line. */
function roofBox(p: Pen, x: number, y: number, w: number, ht: number, f: number, lod: Lod) {
  const dx = 5;
  const dy = -2.6;
  p.edge(f, f + 1, x, y, x, y - ht, 0.25, lod === 3);
  p.edge(f, f + 1, x + w, y, x + w, y - ht, 0.25, lod === 3);
  p.edge(f, f + 1, x, y - ht, x + w, y - ht, 0.45, lod === 3);
  p.seg('L2', f, f + 1, x + w, y - ht, x + w + dx, y - ht + dy, 0, 2);
  p.seg('L2', f, f + 1, x, y - ht, x + dx, y - ht + dy, 0, 1);
  p.seg('L2', f, f + 1, x + dx, y - ht + dy, x + w + dx, y - ht + dy, 1, 3);
  p.seg('L2', f, f + 1, x + w + dx, y - ht + dy, x + w + dx, y + dy, 1, 0);
  for (let i = 1.8; i < ht - 0.8; i += 1.9) p.seg('H', f, f + 1, x + 1, y - i, x + w - 1, y - i);
}

function plant(p: Pen, g: TowerGeometry, h: number): number {
  const m = g.masses[g.masses.length - 1]!;
  const y = g.roofY;
  if (g.lod === 1) return y;
  const f = g.storeys;
  const w = m.x1 - m.x0;
  const ht = Math.min(9, h * 0.6);
  const x = m.x0 + w * range(p.r, 0.2, 0.42);
  const yb = y + m.dy * 0.45;
  roofBox(p, x, yb, w * 0.42, ht, f, g.lod);
  // Mast or cleaning cradle.
  const mx = x + w * (g.tier === 'edge' ? 0.12 : 0.34);
  const mt = yb - ht - (g.tier === 'edge' ? 13 : 9);
  p.seg('L2', f, f + 1, mx, yb - ht, mx, mt, 0, 1);
  if (g.tier === 'edge') {
    p.seg('L3', f, f + 1, mx - 2.6, mt + 4, mx + 2.6, mt + 4);
    p.seg('L3', f, f + 1, mx - 1.8, mt + 7, mx + 1.8, mt + 7);
  } else {
    p.seg('L2', f, f + 1, mx - 3, mt + 1, m.x1 + m.dx + 7, mt + 4, 1, 1);
    p.seg('L3', f, f + 1, m.x1 + m.dx + 6, mt + 4, m.x1 + m.dx + 6, y + 9);
  }
  // Railing on the setback terrace.
  const below = g.masses[g.masses.length - 2]!;
  const ty = -below.f1 * h;
  const rail = (a: number, b: number) => {
    if (b - a < 5) return;
    p.seg('L3', below.f1, below.f1 + 1, a, ty - 3.6, b, ty - 3.6, 1, 1);
    for (let q = a; q <= b; q += 3) p.seg('L3', below.f1, below.f1 + 1, q, ty, q, ty - 3.6);
  };
  rail(below.x0, m.x0);
  rail(m.x1, below.x1);
  return mt - 2;
}

function spire(p: Pen, g: TowerGeometry): number {
  const f = g.storeys;
  const y = g.roofY;
  const m = g.masses[g.masses.length - 1]!;
  const tip = y - SPIRE_RISE * g.u;
  const cx = (m.x0 + m.x1) / 2 + m.dx * 0.12;
  const H = y - tip;
  const w = Math.min(5.5, (m.x1 - m.x0) * 0.2);
  // Lantern under the spire.
  const ly = y - H * 0.13;
  p.edge(f, f + 1, cx - w, y, cx - w * 0.7, ly, 0.3);
  p.edge(f, f + 1, cx + w, y, cx + w * 0.7, ly, 0.3);
  p.edge(f, f + 1, cx - w * 0.9, ly, cx + w * 0.9, ly, 0.5);
  // Needle: two converging edges and a heavier core.
  p.edge(f + 1, f + 3, cx - w * 0.42, ly, cx, tip, 0.3);
  p.edge(f + 1, f + 3, cx + w * 0.42, ly, cx, tip, 0.3);
  if (g.lod > 1) {
    for (let i = 1; i < 7; i++) {
      const t = i / 8;
      const q = w * 0.42 * (1 - t) + 0.5;
      const yy = ly + (tip - ly) * t;
      p.seg('L3', f + 1, f + 3, cx - q, yy, cx + q, yy - 1.4, 0.8, 0.8);
    }
    // Guy lines and the compass arc that set the crown out.
    const sh = g.masses[1]!;
    p.seg('C', f, f + 2, sh.x0, -sh.f1 * PROFIT_PER_FLOOR * g.u, cx, tip, 8, 14, 0.5);
    p.seg('C', f, f + 2, sh.x1, -sh.f1 * PROFIT_PER_FLOOR * g.u, cx, tip, 8, 14, 0.5);
    const R = H * 0.55;
    p.raw('C', f, f + 2, arc(cx, y, R, -2.95, -0.2), R * 3);
    p.raw('C', f, f + 2, arc(cx, y, R * 1.62, -2.75, -0.42), R * 4);
  }
  return tip;
}

const arc = (cx: number, cy: number, R: number, a0: number, a1: number) => {
  const q = (a: number) => `${(cx + R * Math.cos(a)).toFixed(2)} ${(cy + R * Math.sin(a)).toFixed(2)}`;
  return `M${q(a0)}A${R.toFixed(2)} ${R.toFixed(2)} 0 0 1 ${q(a1)}`;
};

function entrance(p: Pen, g: TowerGeometry, h: number) {
  if (g.lod === 1) return;
  const m = g.masses[0]!;
  const o = g.portal;
  if (o) {
    // Stone portal standing proud of the glass: a white frame round a dark door.
    const t = Math.min(3.6, (o.x1 - o.x0) * 0.17);
    const { x0, x1, ht } = o;
    p.edge(0, 1, x0, 0, x0, -ht, 0.35);
    p.edge(0, 1, x1, 0, x1, -ht, 0.35);
    p.edge(0, 1, x0, -ht, x1, -ht, 0.5);
    p.seg('L2', 0, 1, x1, -ht, x1 + 3.4, -ht - 1.9, 0, 1.5);
    p.seg('L2', 0, 1, x0, -ht, x0 + 3.4, -ht - 1.9, 0, 1);
    p.seg('L2', 0, 1, x0 + 3.4, -ht - 1.9, x1 + 3.4, -ht - 1.9, 1, 2);
    p.seg('L2', 0, 1, x1 + 3.4, -ht - 1.9, x1 + 3.4, -1.9, 1, 0);
    p.hatch('H', 0, 1, x1 + 0.4, -ht, x1 + 3.2, -1.5, 1.7, 1);
    p.seg('L2', 0, 1, x0 + t, 0, x0 + t, -ht + t);
    p.seg('L2', 0, 1, x1 - t, 0, x1 - t, -ht + t);
    p.seg('L2', 0, 1, x0 + t, -ht + t, x1 - t, -ht + t, 0.8, 0.8);
    const mid = (x0 + x1) / 2;
    p.seg('L2', 0, 1, mid, 0, mid, -h * 0.82);
    p.seg('L3', 0, 1, x0 + t, -h * 0.82, x1 - t, -h * 0.82);
    if (g.lod === 3) p.hatch('H', 0, 1, x0 + t + 0.4, -ht + t + 0.4, x1 - t - 0.4, -0.5, 2.4, 1);
    return;
  }
  const bw = (m.x1 - m.x0) / m.bays;
  const xa = m.x0 + bw * Math.floor(m.bays / 2);
  const x0 = xa + 1.5;
  const x1 = xa + bw - 1.5;
  const ht = h * 0.78;
  p.seg('L2', 0, 1, x0, 0, x0, -ht, 0, 1);
  p.seg('L2', 0, 1, x1, 0, x1, -ht, 0, 1);
  p.seg('L2', 0, 1, (x0 + x1) / 2, 0, (x0 + x1) / 2, -ht);
  p.hatch('H', 0, 1, x0, -ht, x1, 0, 2.2, 1);
  const c = bw * 0.55;
  p.edge(0, 1, x0 - c, -ht - 1, x1 + c, -ht - 1, 0.35);
  p.seg('L2', 0, 1, x0 - c, -ht + 1.2, x1 + c, -ht + 1.2, 1, 1);
  p.seg('L3', 0, 1, x0 - c + 2, -ht - 1, x0, -ht - 6);
  p.seg('L3', 0, 1, x1 + c - 2, -ht - 1, x1, -ht - 6);
}
