import { type Rng, range } from './rng';

/** Line classes. See PLAN-visual section 4. */
export type LineClass = 'L1' | 'L1b' | 'L1c' | 'L2' | 'L3' | 'H' | 'C' | 'S' | 'P';

export interface InkPath {
  cls: LineClass;
  /** Storey span over which the group is drawn during a reveal. */
  s: number;
  e: number;
  d: string;
  /** Longest contour, for the dash animation. */
  len: number;
}

const f = (n: number) => {
  const s = (Math.round(n * 100) / 100).toString();
  return s === '-0' ? '0' : s;
};

export class Pen {
  readonly groups = new Map<string, InkPath>();
  /** k scales overshoot, so small drawings are not all whiskers. */
  constructor(
    readonly r: Rng,
    readonly k = 1,
    /** Storeys per ink group: tall towers go up two at a time, which halves the element count. */
    readonly lift: 1 | 2 = 1,
  ) {}

  private push(cls: LineClass, s: number, e: number, d: string, len: number) {
    if (this.lift === 2) {
      s = Math.floor(s / 2) * 2;
      e = Math.max(s + 2, Math.ceil(e / 2) * 2);
    }
    const key = `${cls}|${s}|${e}`;
    const g = this.groups.get(key);
    if (g) {
      g.d += d;
      if (len > g.len) g.len = len;
    } else this.groups.set(key, { cls, s, e, d, len });
  }

  /** One hand-drawn segment: bow, wobble and independent overshoot at both ends. */
  seg(cls: LineClass, s: number, e: number, x0: number, y0: number, x1: number, y1: number, o0 = 0, o1 = 0, bow = 0.5) {
    const r = this.r;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const L = Math.hypot(dx, dy) || 0.001;
    o0 *= this.k;
    o1 *= this.k;
    const ux = dx / L;
    const uy = dy / L;
    const ax = x0 - ux * o0;
    const ay = y0 - uy * o0;
    const bx = x1 + ux * o1;
    const by = y1 + uy * o1;
    const len = L + o0 + o1;
    let d: string;
    if (len < 14) d = `M${f(ax)} ${f(ay)}L${f(bx)} ${f(by)}`;
    else {
      const k1 = (r() - 0.5) * 2 * bow;
      const k2 = len > 60 ? (r() - 0.5) * 2 * bow : k1;
      const c1x = ax + (bx - ax) * 0.33 - uy * k1;
      const c1y = ay + (by - ay) * 0.33 + ux * k1;
      const c2x = ax + (bx - ax) * 0.67 - uy * k2;
      const c2y = ay + (by - ay) * 0.67 + ux * k2;
      d = `M${f(ax)} ${f(ay)}C${f(c1x)} ${f(c1y)} ${f(c2x)} ${f(c2y)} ${f(bx)} ${f(by)}`;
    }
    this.push(cls, s, e, d, len + 1);
  }

  /** Outline edge: main pass, lighter second pass with its own angle and overshoot, and pressure at the ends. */
  edge(s: number, e: number, x0: number, y0: number, x1: number, y1: number, k = 1, second = true) {
    const r = this.r;
    const L = Math.hypot(x1 - x0, y1 - y0) || 1;
    const ux = (x1 - x0) / L;
    const uy = (y1 - y0) / L;
    const o = () => range(r, 3.6, 6.4) * k;
    const oa = o();
    const ob = o();
    this.seg('L1', s, e, x0, y0, x1, y1, oa, ob, 0.45);
    if (second) {
      const off = (r() < 0.5 ? -1 : 1) * range(r, 1.2, 2);
      const tilt = range(r, -1, 1);
      const nx = -uy;
      const ny = ux;
      this.seg(
        'L1b',
        s,
        e,
        x0 + nx * off,
        y0 + ny * off,
        x1 + nx * (off + tilt),
        y1 + ny * (off + tilt),
        o() * 1.25 + 1.5 * k,
        o() * 1.25 + 1.5 * k,
        0.9,
      );
      if (L > 18) {
        const a = Math.min(L * 0.18, range(r, 4, 9));
        const b = Math.min(L * 0.18, range(r, 4, 9));
        this.seg('L1c', s, e, x0, y0, x0 + ux * a, y0 + uy * a, oa * 0.45, 0, 0);
        this.seg('L1c', Math.max(s, e - 1), e, x1 - ux * b, y1 - uy * b, x1, y1, 0, ob * 0.45, 0);
      }
    }
  }

  /** Structure line: about a third of its ends run past. */
  line(cls: LineClass, s: number, e: number, x0: number, y0: number, x1: number, y1: number, p = 0.3) {
    const r = this.r;
    this.seg(
      cls,
      s,
      e,
      x0,
      y0,
      x1,
      y1,
      r() < p ? range(r, 2, 5) : r() * 0.6,
      r() < p ? range(r, 2, 5) : r() * 0.6,
      0.4,
    );
  }

  raw(cls: LineClass, s: number, e: number, d: string, len: number) {
    this.push(cls, s, e, d, len);
  }

  /** 45-degree hatching inside a rectangle. dir 1 rises to the right, -1 falls. */
  hatch(
    cls: LineClass,
    s: number,
    e: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    gap: number,
    dir: 1 | -1 = 1,
    skip = 0.06,
  ) {
    const r = this.r;
    const w = x1 - x0;
    const h = y1 - y0;
    for (let c = gap * range(r, 0.4, 1); c < w + h; c += gap * range(r, 0.82, 1.2)) {
      if (r() < skip) continue;
      // Along the bottom then up the right-hand side.
      const ax = Math.max(0, c - h);
      const ay = Math.min(h, c);
      const bx = Math.min(w, c);
      const by = Math.max(0, c - w);
      const j = () => range(r, -1, 1.1);
      const X = (v: number) => (dir === 1 ? x0 + v : x1 - v);
      const ja = j();
      const jb = j();
      const sg = dir;
      this.push(
        cls,
        s,
        e,
        `M${f(X(ax) - sg * ja)} ${f(y0 + ay + ja)}L${f(X(bx) + sg * jb)} ${f(y0 + by - jb)}`,
        Math.hypot(bx - ax, by - ay) + 4,
      );
    }
  }
}
