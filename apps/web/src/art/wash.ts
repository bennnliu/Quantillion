import { PROFIT_PER_FLOOR } from '@quantillion/shared';
import { PANE_DARK, PANE_DRY, PANE_LIT, PANE_NORMAL, pavSlab, type TowerGeometry } from './geometry';
import { N, fields } from './noise';
import { clamp, mulberry32, range, seedNumber, stream } from './rng';
import { ACCENT, PAPER_RGB, PIGMENT } from './tokens';

/**
 * Watercolour by subtractive mixing. Every pixel accumulates pigment density from an underwash,
 * a second glaze and the individual panes; the colour is pigment^density, as light passing twice
 * through a transparent film. Edges are signed distances bent by noise, which gives bleeding,
 * dry-brush gaps and the dark rim where a puddle dried.
 */
export interface WashBitmap {
  canvas: HTMLCanvasElement;
  /** Offset of the bitmap from the tower origin (centre-line, ground), CSS px. */
  x: number;
  y: number;
  w: number;
  h: number;
}

const rgb = (hex: string): [number, number, number] =>
  [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const lnT = (hex: string) => rgb(hex).map((v) => Math.log(Math.max(6, v) / 255)) as [number, number, number];

const M = N - 1;
const EXP_N = 1024;
const EXP_MAX = 6;
let expLut: Float32Array | null = null;
function lut(): Float32Array {
  if (!expLut) {
    expLut = new Float32Array(EXP_N + 1);
    for (let i = 0; i <= EXP_N; i++) expLut[i] = Math.exp((-i / EXP_N) * EXP_MAX);
  }
  return expLut;
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** Strength of the two washes and the panes, by tier order. */
const DEPTH: Record<string, { under: number; glaze: number; pane: number }> = {
  consensus: { under: 0.62, glaze: 0.7, pane: 1.5 },
  crowded: { under: 0.45, glaze: 0.42, pane: 1.05 },
  offindex: { under: 0.5, glaze: 0.72, pane: 1.25 },
  edge: { under: 0.35, glaze: 0.72, pane: 1.1 },
  darkpool: { under: 0.26, glaze: 0.6, pane: 1.14 },
  fattail: { under: 0.24, glaze: 0.56, pane: 1.12 },
};

export function paintWash(g: TowerGeometry, dpr: number): WashBitmap | null {
  if (!g.glazing.length) return null;
  const { tier, lod, u } = g;
  const r = stream(g.seed, 4);
  const pad = lod === 1 ? 10 : 42;
  const drop = lod === 1 ? 4 : 26;
  const left = Math.floor(g.left - pad);
  const top = Math.floor(g.roofY - pad);
  const w = Math.ceil(g.right + pad) - left;
  const h = drop - top;
  const pw = Math.round(w * dpr);
  const ph = Math.round(h * dpr);
  const canvas = makeCanvas(pw, ph);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const img = ctx.createImageData(pw, ph);
  const px = img.data;
  const { a: A, b: B, g: G } = fields();
  const E = lut();
  const ES = EXP_N / EXP_MAX;

  const c0 = lnT(PIGMENT[tier][0]);
  const c1 = lnT(PIGMENT[tier][1]);
  const k0 = lnT(ACCENT[tier][0]);
  const k1 = lnT(ACCENT[tier][1]);
  const shade = lnT('#5B7FA6');
  const D = DEPTH[tier]!;
  const mini = lod === 1;

  // Misregistration, and a random window into the noise.
  const mx = range(r, 1, 3) * (r() < 0.5 ? -1 : 1) * (mini ? 0.4 : 1);
  const my = range(r, -2, 1.5) * (mini ? 0.4 : 1);
  const ox = Math.floor(r() * N);
  const oy = Math.floor(r() * N);
  const seed2 = seedNumber(g.seed);
  // Looseness of the brush follows the size of the drawing.
  const loose = clamp(u / 0.28, 0.18, 1);
  const bend = 13 * loose;
  // Heavier drop of colour, and the corner where the brush lifted.
  const H = -g.roofY;
  const hot = {
    x: range(r, -0.1, 0.5) * g.right,
    y: -H * range(r, 0.3, 0.62),
    rx: g.right * 0.8,
    ry: Math.max(26, H * 0.3),
  };

  // Where the paint got away. Number, side, size and hue all vary: some towers barely leak, some flood one corner.
  const W2 = (g.right - g.left) / 2;
  const mid = (g.right + g.left) / 2;
  const crownM = g.masses[g.masses.length - 1]!;
  const lobes = Array.from({ length: mini ? 1 : 1 + Math.floor(r() * 4) }, (_, i) => {
    const q = r();
    // Big ones are rare and thin; small ones are common and dark.
    const big = i === 0 ? range(r, 0.45, 1) : r() ** 2.2;
    const at =
      q < 0.36
        ? { x: g.left, y: -H * range(r, 0.06, 0.9) }
        : q < 0.72
          ? { x: g.right, y: -H * range(r, 0.06, 0.9) }
          : q < 0.86
            ? { x: r() < 0.5 ? crownM.x0 : crownM.x1 + crownM.dx, y: -H }
            : { x: mid + W2 * range(r, -0.9, 0.9), y: 2 };
    return {
      ...at,
      rx: loose * range(r, 18, 40),
      ry: loose * (7 + 30 * big) + H * 0.05 * r(),
      amp: loose * (5 + 19 * big) * range(r, 0.8, 1.15),
      tint: Math.floor(r() * 3),
      thin: 1 - 0.45 * big,
    };
  });
  // The brush leaned one way: that side is flooded, the other stops short of the ink.
  const lean = range(r, 2, 5) * (r() < 0.5 ? -1 : 1) * loose;
  // Long strips just inside the outline that were never painted.
  const bare = Array.from({ length: mini ? 0 : 2 + Math.floor(r() * 2) }, (_, i) => {
    const m =
      g.masses[Math.min(g.masses.length - 1, i === 0 ? Math.min(1, g.masses.length - 1) : Math.floor(r() * 3))]!;
    const y0 = m.f0 * PROFIT_PER_FLOOR * u;
    const y1 = m.f1 * PROFIT_PER_FLOOR * u;
    return {
      m,
      left: r() < 0.6,
      y: -range(r, y0 + (y1 - y0) * 0.35, y1),
      ry: Math.max(9, (y1 - y0) * range(r, 0.16, 0.38)),
      w: range(r, 3, 6) * loose,
    };
  });
  // Wet drops that spread across the frames: they ignore every line.
  const wet = Array.from({ length: mini ? 0 : 2 + Math.floor(r() * 2 + H / 130) }, () => {
    const m = g.masses[Math.floor(r() * g.masses.length)]!;
    const sz = loose * range(r, 14, 32);
    return {
      x: range(r, m.x0, m.x1),
      y: -range(r, m.f0, m.f1) * PROFIT_PER_FLOOR * u,
      rx: sz,
      ry: sz * range(r, 0.8, 1.7),
      // A backrun pushes pigment to its rim and leaves the middle pale.
      back: r() < 0.4,
      tint: r() < 0.5 ? 0 : 1,
    };
  });
  // One raking band of light across the glass, and the city opposite reflected in the lower floors.
  const rake = range(r, 0.35, 0.6);
  const shaft = range(r, -0.35, 0.3) * g.right - H * 0.55 * rake;
  const shaftW = range(r, 9, 17) * (mini ? 0.4 : 1);
  const skyline = Array.from({ length: 9 }, () => H * range(r, 0.12, 0.42));
  // Per pane: how carefully it was filled. Negative stops short of the frame, positive floods over it.
  const care = g.glazing.map((gl) => gl.kind.map(() => (r() < 0.3 ? range(r, 0.7, 1.9) : range(r, -0.35, 0.5))));

  const gs = g.glazing.map((gl, gi) => {
    const m = gl.mass;
    // Pavilion glass starts under the slab roof.
    const y1 =
      -m.f1 * PROFIT_PER_FLOOR * u + (tier === 'consensus' ? (mini ? m.dy : pavSlab(PROFIT_PER_FLOOR * u)) : 0);
    return {
      gl,
      care: care[gi]!,
      x0: m.x0,
      x1: m.x1,
      y0: -m.f0 * PROFIT_PER_FLOOR * u,
      y1,
      dx: m.dx,
      dy: m.dy,
      bays: m.bays,
      bw: (m.x1 - m.x0) / m.bays,
      rows: m.f1 - m.f0,
    };
  });
  const sh = PROFIT_PER_FLOOR * u;
  const po = g.portal;
  const groundOpen = tier === 'offindex';

  for (let j = 0; j < ph; j++) {
    const y = top + (j + 0.5) / dpr;
    for (let i = 0; i < pw; i++) {
      const x = left + (i + 0.5) / dpr;
      // Noise at three scales. Texel steps are in CSS px so every density looks alike.
      const nx = x * 1.05 + ox;
      const ny = y * 1.05 + oy;
      const a = smooth(A, nx, ny);
      const b = smooth(B, nx, ny);
      const i2 = ((((ny * 2.7) | 0) & M) << 9) | (((nx * 2.7) | 0) & M);
      const c = A[i2]!;
      const gr = G[((((y * 1.9 + 900) | 0) & M) << 9) | (((x * 1.9 + 900) | 0) & M)]!;
      const wx = x - mx + (a - 0.5) * bend + (c - 0.5) * 3;
      const wy = y - my + (b - 0.5) * bend + (c - 0.5) * 3;

      // Signed distance to the building outline (front and side), negative inside.
      let d = 1e3;
      let pane = 0;
      let tone = 0;
      let side = 0;
      let slabHere = 0;
      // How wet this spot got: 1 painted, near 0 bare paper.
      let wash = 1;
      for (let q = 0; q < gs.length; q++) {
        const m = gs[q]!;
        const cx = (m.x0 + m.x1) / 2;
        const hw = (m.x1 - m.x0) / 2;
        const cy = (m.y0 + m.y1) / 2;
        const hh = (m.y0 - m.y1) / 2;
        const ax = Math.abs(wx - cx) - hw;
        const ay = Math.abs(wy - cy) - hh;
        const df = Math.max(ax, ay);
        if (df < d) d = df;
        const t = (wx - m.x1) / m.dx;
        const tc = t < 0 ? 0 : Math.min(t, 1);
        const bx = Math.abs(wx - m.x1 - m.dx / 2) - m.dx / 2;
        const by = Math.abs(wy - tc * m.dy - cy) - hh;
        const ds = Math.max(bx, by);
        if (ds < d) d = ds;

        // The panes themselves are painted carefully: almost registered with the ink.
        const fx = x - mx * 0.22;
        const fy = y - my * 0.22;
        if (fx > m.x0 && fx < m.x1 && fy > m.y1 && fy < m.y0) {
          const fl = Math.min(m.rows - 1, ((m.y0 - fy) / sh) | 0);
          const col = Math.min(m.bays - 1, ((fx - m.x0) / m.bw) | 0);
          const inX = fx - m.x0 - col * m.bw;
          const rowTop = m.y0 - (fl + 1) * sh;
          const inY = fy - Math.max(rowTop + (rowTop < m.y1 - 0.1 ? 0 : m.gl.slab), m.y1);
          const botY = m.y0 - fl * sh - fy;
          const id = fl * m.bays + col;
          const br = m.gl.brush[id]!;
          // Runs: the frame between two wet panes is flooded.
          let e = col > 0 && m.gl.brush[id - 1]!.right ? 4 : inX - 0.55;
          const e2 = br.right ? 4 : m.bw - inX - 0.75;
          if (e2 < e) e = e2;
          if (inY < e) e = br.up ? Math.max(inY, 1.2) : inY;
          if (botY - 0.2 < e) e = botY - 0.2;
          e += (c - 0.5) * 2.2 + (a - 0.5) * 1.6 + (mini ? 0.4 : m.care[id]!);
          if (br.cut && !mini) {
            const k = br.cut[0] * inX + br.cut[1] * inY + br.cut[2] + (c - 0.5) * 3.2 + (a - 0.5) * 4.5 * loose;
            if (k < 1) wash = Math.min(wash, k < 0 ? 0.26 : 0.26 + 0.74 * k);
            if (k < e) e = k;
          }
          // Three storeys at 6 px: one white pane would empty the building.
          const kind = mini && tier === 'crowded' ? PANE_NORMAL : m.gl.kind[id]!;
          const tn = m.gl.tone[id]!;
          if (e > 0) {
            const cover = e > 0.8 ? 1 : e / 0.8;
            // Near-white panes keep a breath of colour at the foot.
            const dry = kind === PANE_DRY ? 0.05 + 0.1 * clamp(inY / sh - 0.45, 0, 1) : 1;
            // The Fat Tail glows through its pale panes; bare white would look like a hole.
            if (kind === PANE_DRY) wash = Math.min(wash, 1 - (tier === 'fattail' ? 0.5 : 0.86) * cover);
            // Each pane is its own little graded puddle, darker at the rim and toward one end.
            const rim = e < 1.6 ? 0.16 * (1.6 - e) : 0;
            const hgt = sh - m.gl.slab;
            const grad = 0.82 + 0.36 * (inY / hgt);
            pane = cover * dry * (0.16 + 1.12 * tn) * (grad + rim);
            tone = tn;
            if (kind === PANE_DARK) {
              pane *= 1.22;
              tone = Math.min(1, tn + 0.25);
            }
            if (groundOpen && fl === 0 && m.gl.mass.f0 === 0) pane *= 1.25;
          } else slabHere = 1;
        }
        for (let k = 0; k < bare.length; k++) {
          const o = bare[k]!;
          if (o.m !== m.gl.mass) continue;
          const v = (y - o.y) / o.ry;
          const into = o.left ? wx - (b - 0.5) * 5 - m.x0 : m.x1 - wx + (b - 0.5) * 5;
          const lim = o.w * (1 - v * v) * (0.55 + 0.9 * c);
          if (v * v < 1 && into > -20 && into < lim && fx < m.x1) {
            const f = clamp((lim - into) / 0.9, 0, 1);
            wash = Math.min(wash, 1 - 0.92 * f);
            pane *= 1 - 0.95 * f;
          }
        }
        if (fx > m.x1 && fx < m.x1 + m.dx) {
          const st = (fx - m.x1) / m.dx;
          const yy = fy - st * m.dy;
          if (yy > m.y1 && yy < m.y0) side = 1;
        }
      }

      // Underwash: loose, spreads past the ink in places and stops short in others.
      let spread = (-5 + 12 * (b * 0.6 + a * 0.4)) * loose + clamp((x - mid) / W2, -1, 1) * lean;
      let tint0 = 0;
      let tint1 = 0;
      let thin = 1;
      for (let q = 0; q < lobes.length; q++) {
        const o = lobes[q]!;
        const ly = (y - o.y) / o.ry;
        const lx = (x - o.x) / o.rx;
        const v = ly * ly + lx * lx;
        if (v < 1) {
          spread += o.amp * (1 - v) * (0.35 + b);
          if (d > -2) {
            if (o.tint === 0) tint0 = Math.max(tint0, 1 - v);
            else if (o.tint === 1) tint1 = Math.max(tint1, 1 - v);
            thin = Math.min(thin, o.thin + v * (1 - o.thin));
          }
        }
      }
      const du = d - spread + (gr - 0.5) * 1.1;
      let dens = 0;
      if (du < 0.7) {
        const m1 = du < -0.7 ? 1 : (0.7 - du) / 1.4;
        const rim = du < 0 ? E[Math.min(EXP_N, (-du * 0.75 * ES) | 0)]! : 0;
        dens += m1 * D.under * (0.55 + 0.9 * a) + rim * m1 * D.under * 0.95;
      }
      // Second glaze, tighter and shifted, so its rim crosses the façade.
      const dg = d + (1.5 + 17 * (a - 0.46)) * loose + (gr - 0.5) * 0.9;
      const hx = (x - hot.x) / hot.rx;
      const hy = (y - hot.y) / hot.ry;
      const pool = 1 / (1 + 1.6 * (hx * hx + hy * hy));
      if (dg < 0.6) {
        const m2 = dg < -0.6 ? 1 : (0.6 - dg) / 1.2;
        const rim = dg < 0 ? E[Math.min(EXP_N, (-dg * 0.8 * ES) | 0)]! : 0;
        dens += m2 * D.glaze * (0.35 + 0.95 * pool * (0.5 + b)) + rim * m2 * D.glaze * 0.55;
      }
      if (pane > 0) {
        // Cloud and light travel across all panes as one reflection.
        let cloud = 0.3 + 1.2 * (a * 0.6 + c * 0.22 + pool * 0.42);
        const band = Math.abs(x + y * rake * -1 - shaft * -1 - (a - 0.5) * 22) / shaftW;
        if (band < 1.25) cloud *= band < 0.75 ? 0.4 : 0.4 + 1.2 * (band - 0.75);
        const sk = skyline[(((x - g.left) / 17) | 0) % 9]! + (c - 0.5) * 5;
        if (-y < sk) cloud *= 1.28;
        // Toward the street the paint thins out and the pencil takes over.
        const low = -y / (H * 0.24 + 14);
        if (low < 1) cloud *= 0.5 + 0.5 * low;
        dens += pane * D.pane * cloud;
      }
      if (slabHere && dens > 0) dens *= 0.62;
      if (d > 0) dens *= thin;
      dens *= wash;
      if (d < 3) {
        for (let q = 0; q < wet.length; q++) {
          const o = wet[q]!;
          const ex = (x + (a - 0.5) * 22 * loose - o.x) / o.rx;
          const ey = (y + (b - 0.5) * 22 * loose - o.y) / o.ry;
          const v = 1 - ex * ex - ey * ey + (c - 0.5) * 0.16;
          if (v <= 0) continue;
          const rim = Math.exp(-v * 15);
          const k = wash < 0.5 ? 0.35 : 1;
          if (o.back) dens = dens * (1 - 0.42 * Math.min(1, v * 5)) + 0.5 * rim * k;
          else {
            dens += (0.2 + 0.22 * v + 0.42 * rim) * k * Math.min(1, v * 12);
            if (o.tint) tint1 = Math.max(tint1, 0.6);
            else tint0 = Math.max(tint0, 0.6);
          }
        }
      }
      let door = 0;
      if (po && x > po.x0 && x < po.x1 + 3.4 && y > -po.ht - 1.5 && y < 0.5) {
        const t = Math.min(3.6, (po.x1 - po.x0) * 0.17);
        if (x > po.x0 + t && x < po.x1 - t && y > -po.ht + t) {
          door = 1;
          dens = 0.75 + 0.9 * a + 0.4 * (y / po.ht + 1);
        } else dens *= 0.1;
      }
      if (side) dens = dens * 0.62 + D.pane * 0.3;
      if (dens <= 0.004) continue;
      // Granulation settles in the tooth of the paper.
      dens *= 0.86 + 0.3 * gr;
      // Fade to nothing below ground: a wet reflection.
      if (y > 0) dens *= Math.max(0, 1 - y / (mini ? 3 : 7 + 16 * b)) * (0.35 + 0.5 * a);

      let t = 0.1 + 0.62 * tone + 0.42 * pool + (b - 0.5) * 0.7;
      t = t < 0 ? 0 : Math.min(t, 1);
      const kk = c * 0.35 + b * 0.65;
      const s0 = Math.min(0.85, (a > 0.56 ? Math.min(0.75, (a - 0.56) * 4.2) : 0) + tint0 * 0.7);
      const s1 = Math.min(0.85, (kk < 0.42 ? Math.min(0.6, (0.42 - kk) * 4) : 0) + tint1 * 0.7);
      const s = Math.max(1 - s0 - s1, 0);
      if (mini && tier === 'consensus') dens = Math.max(dens, d < 0.5 ? 3 : dens);
      const o = (j * pw + i) * 4;
      let lr = (c0[0] + (c1[0] - c0[0]) * t) * s + k0[0] * s0 + k1[0] * s1;
      let lg = (c0[1] + (c1[1] - c0[1]) * t) * s + k0[1] * s0 + k1[1] * s1;
      let lb = (c0[2] + (c1[2] - c0[2]) * t) * s + k0[2] * s0 + k1[2] * s1;
      if (door) {
        lr = shade[0];
        lg = shade[1];
        lb = shade[2];
      }
      const T0 = E[Math.min(EXP_N, (-lr * dens * ES) | 0)]!;
      const T1 = E[Math.min(EXP_N, (-lg * dens * ES) | 0)]!;
      const T2 = E[Math.min(EXP_N, (-lb * dens * ES) | 0)]!;
      const mn = T0 < T1 ? Math.min(T0, T2) : Math.min(T1, T2);
      const al = 1 - mn;
      if (al < 0.004) continue;
      // Same result as multiplying the paper by T, expressed as an ordinary translucent colour.
      px[o] = (PAPER_RGB[0] * (T0 - mn)) / al;
      px[o + 1] = (PAPER_RGB[1] * (T1 - mn)) / al;
      px[o + 2] = (PAPER_RGB[2] * (T2 - mn)) / al;
      px[o + 3] = al * 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  if (!mini) splatter(ctx, g, dpr, left, top, mulberry32(seed2 ^ 0x5bd1e995));
  return { canvas, x: left, y: top, w, h };
}

function splatter(
  ctx: CanvasRenderingContext2D,
  g: TowerGeometry,
  dpr: number,
  left: number,
  top: number,
  r: () => number,
) {
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.translate(-left, -top);
  const H = -g.roofY;
  // White specks: masking fluid flicked over the glass, in a loose cluster.
  const main = g.masses[Math.min(1, g.masses.length - 1)]!;
  const cx = range(r, main.x0 + 8, main.x1 - 4);
  const cy = -H * range(r, 0.35, 0.75);
  const n = 7 + Math.floor(r() * 9);
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < n; i++) {
    const a = r() * 6.283;
    const q = r() ** 0.7 * Math.min(26, 8 + H * 0.12);
    ctx.globalAlpha = range(r, 0.55, 0.95);
    blob(ctx, cx + Math.cos(a) * q, cy + Math.sin(a) * q * 1.3, range(r, 0.4, 1.7), r);
  }
  // Pigment flicked off the brush.
  ctx.globalCompositeOperation = 'source-over';
  const k = 7 + Math.floor(r() * 8);
  const right = r() < 0.5;
  for (let i = 0; i < k; i++) {
    const side = r() < 0.75 ? right : !right;
    const off = r() ** 1.7 * 28 + 2;
    const x = side ? g.right + off : g.left - off;
    const y = -H * range(r, 0.05, 1.02) - r() * 10;
    ctx.fillStyle = r() < 0.3 ? ACCENT[g.tier][0] : PIGMENT[g.tier][1];
    ctx.globalAlpha = range(r, 0.25, 0.7);
    blob(ctx, x, y, 0.5 + r() ** 3 * 2, r);
  }
  ctx.restore();
}

function blob(ctx: CanvasRenderingContext2D, x: number, y: number, R: number, r: () => number) {
  ctx.beginPath();
  ctx.ellipse(x, y, R * range(r, 0.8, 1.3), R * range(r, 0.7, 1), r() * 3, 0, 6.2832);
  ctx.fill();
}

/* ---------- Fat Tail sky ---------- */

/** Peach, rose and lilac wet-in-wet behind the crown. The only warm colour in the game. */
export function paintBloom(g: TowerGeometry, dpr: number): WashBitmap | null {
  if (g.tier !== 'fattail' || g.lod === 1) return null;
  const H = -g.roofY;
  const R = clamp(H * 0.41, 34, 150);
  const r = stream(g.seed, 5);
  const blobs = [
    { x: R * 0.62, y: -H * 0.86, r: R * 0.78, c: lnT('#F2B38A') },
    { x: -R * 0.5, y: -H * 0.78, r: R * 0.72, c: lnT('#EE9DB0') },
    { x: -R * 0.08, y: -H * 1.03, r: R * 0.68, c: lnT('#B8A1DE') },
    { x: R * 0.9, y: -H * 0.55, r: R * 0.42, c: lnT('#EE9DB0') },
    { x: -R * 0.95, y: -H * 1.02, r: R * 0.42, c: lnT('#F2B38A') },
  ];
  const left = Math.floor(-R * 1.75);
  const w = Math.ceil(R * 3.6);
  const top = Math.floor(-H * 1.03 - R * 0.95);
  const h = Math.ceil(-H * 0.2 - top);
  const s = Math.max(0.75, dpr * 0.45);
  const pw = Math.round(w * s);
  const ph = Math.round(h * s);
  const canvas = makeCanvas(pw, ph);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const img = ctx.createImageData(pw, ph);
  const px = img.data;
  const { a: A, b: B, g: G } = fields();
  const E = lut();
  const ES = EXP_N / EXP_MAX;
  const ox = r() * N;
  const oy = r() * N;
  const zoom = 62 / R;
  for (let j = 0; j < ph; j++) {
    const y = top + (j + 0.5) / s;
    const edgeY = Math.min(1, j / (ph * 0.1), (ph - j) / (ph * 0.3));
    for (let i = 0; i < pw; i++) {
      const x = left + (i + 0.5) / s;
      const a = smooth(A, x * zoom + ox, y * zoom + oy);
      const b = smooth(B, x * zoom + ox, y * zoom + oy);
      const c = smooth(A, x * zoom * 2.7 + oy, y * zoom * 2.7 + ox);
      const gr = G[((((y * 1.9 + 900) | 0) & M) << 9) | (((x * 1.9 + 900) | 0) & M)]!;
      const wx = x + (a - 0.5) * R * 0.95;
      const wy = y + (b - 0.5) * R * 0.95;
      let lr = 0;
      let lg = 0;
      let lb = 0;
      let sum = 0;
      for (let q = 0; q < blobs.length; q++) {
        const o = blobs[q]!;
        const dx = (wx - o.x) / o.r;
        const dy = (wy - o.y) / o.r;
        const d2 = dx * dx + dy * dy;
        if (d2 > 6) continue;
        const v = Math.exp(-d2 * 1.5);
        const v2 = v * v;
        sum += v;
        lr += o.c[0] * v2;
        lg += o.c[1] * v2;
        lb += o.c[2] * v2;
        W[q] = v2;
      }
      if (sum < 0.03) continue;
      let wt = 0;
      for (let q = 0; q < blobs.length; q++) {
        wt += W[q]!;
        W[q] = 0;
      }
      if (wt < 1e-6) continue;
      const ex = (i / pw - 0.5) * 2;
      const ey = (j / ph - 0.46) * 1.9;
      const side = clamp((1.05 - Math.sqrt(ex * ex + ey * ey)) * 2.2, 0, 1);
      const v = Math.min(1, sum) * Math.min(1, side) * Math.max(0, edgeY) + (c - 0.5) * 0.16;
      // The puddle's edge is crisp where it dried and lost where the paper was wet.
      const soft = 0.012 + 0.34 * clamp((b - 0.42) * 3, 0, 1);
      const m1 = clamp((v - 0.2) / soft, 0, 1);
      if (m1 <= 0) continue;
      const rim1 = soft < 0.1 ? Math.exp(-(v - 0.2) * 26) * 0.42 : 0;
      const lvl = v * 0.55 + a * 0.55;
      const soft2 = 0.015 + 0.3 * clamp((a - 0.4) * 3, 0, 1);
      const m2 = clamp((lvl - 0.5) / soft2, 0, 1);
      const rim2 = soft2 < 0.12 && m2 > 0 ? Math.exp(-(lvl - 0.5) * 34) * 0.3 : 0;
      const den = ((m1 * (0.14 + 0.5 * v * (0.3 + c)) + rim1 * m1 + m2 * 0.24 + rim2 * 0.8) * (0.82 + 0.32 * gr)) / wt;
      const T0 = E[Math.min(EXP_N, (-lr * den * ES) | 0)]!;
      const T1 = E[Math.min(EXP_N, (-lg * den * ES) | 0)]!;
      const T2 = E[Math.min(EXP_N, (-lb * den * ES) | 0)]!;
      const mn = Math.min(T0, T1, T2);
      const al = 1 - mn;
      if (al < 0.004) continue;
      const o = (j * pw + i) * 4;
      px[o] = (PAPER_RGB[0] * (T0 - mn)) / al;
      px[o + 1] = (PAPER_RGB[1] * (T1 - mn)) / al;
      px[o + 2] = (PAPER_RGB[2] * (T2 - mn)) / al;
      px[o + 3] = al * 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return { canvas, x: left, y: top, w, h };
}
const W = new Float64Array(8);

/** Bilinear sample of a tileable field. */
function smooth(f: Float32Array, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = x - x0;
  const ty = y - y0;
  const xa = x0 & M;
  const xb = (x0 + 1) & M;
  const ya = (y0 & M) << 9;
  const yb = ((y0 + 1) & M) << 9;
  return (f[ya | xa]! * (1 - tx) + f[ya | xb]! * tx) * (1 - ty) + (f[yb | xa]! * (1 - tx) + f[yb | xb]! * tx) * ty;
}

/* ---------- cache ---------- */

const cache = new Map<string, WashBitmap | null>();
const LIMIT = 48;
function remember(key: string, make: () => WashBitmap | null): WashBitmap | null {
  if (cache.has(key)) {
    const v = cache.get(key)!;
    cache.delete(key);
    cache.set(key, v);
    return v;
  }
  const v = make();
  cache.set(key, v);
  if (cache.size > LIMIT) cache.delete(cache.keys().next().value!);
  return v;
}
const keyOf = (g: TowerGeometry, dpr: number, k: string) =>
  `${k}|${g.tier}|${g.seed}|${g.lod}|${dpr}|${g.u.toFixed(4)}|${g.pitch.toFixed(2)}`;
export const washFor = (g: TowerGeometry, dpr: number) => remember(keyOf(g, dpr, 'w'), () => paintWash(g, dpr));
export const bloomFor = (g: TowerGeometry, dpr: number) => remember(keyOf(g, dpr, 'b'), () => paintBloom(g, dpr));
const drawable = (g: TowerGeometry) => g.glazing.length > 0;
const blooms = (g: TowerGeometry) => g.tier === 'fattail' && g.lod > 1;
export const washReady = (g: TowerGeometry, dpr: number) => !drawable(g) || cache.has(keyOf(g, dpr, 'w'));
export const bloomReady = (g: TowerGeometry, dpr: number) => !blooms(g) || cache.has(keyOf(g, dpr, 'b'));
/** Paints one missing bitmap. False when everything is already in the cache. */
export function warmOne(gs: readonly TowerGeometry[], dpr: number): boolean {
  for (const g of gs) {
    if (!washReady(g, dpr)) {
      washFor(g, dpr);
      return true;
    }
    if (!bloomReady(g, dpr)) {
      bloomFor(g, dpr);
      return true;
    }
  }
  return false;
}

/** Warm windows, one at a time, over ordinary glass. `on(i, n)` is 0..1 for the i-th of n. */
export function paintLit(ctx: CanvasRenderingContext2D, g: TowerGeometry, on: (i: number, n: number) => number) {
  if (g.tier !== 'fattail') return;
  const r = stream(g.seed, 7);
  const h = PROFIT_PER_FLOOR * g.u;
  const all: Array<[number, number, number, number]> = [];
  for (const gl of g.glazing) {
    gl.kind.forEach((k, i) => {
      if (k !== PANE_LIT) return;
      const b = i % gl.mass.bays;
      const fl = gl.mass.f0 + Math.floor(i / gl.mass.bays);
      all.push([gl.xs[b]! + 0.7, -(fl + 1) * h + gl.slab, gl.xs[b + 1]! - 0.9, -fl * h - 0.4]);
    });
  }
  all.forEach(([x0, y0, x1, y1], i) => {
    const j = () => range(r, -0.5, 0.6) * Math.min(1, h / 12);
    const pts = [x0 + j(), y0 + j(), x1 + j(), y0 + j(), x1 + j(), y1 + j(), x0 + j(), y1 + j()] as const;
    const deep = r() < 0.5;
    const a = on(i, all.length);
    if (a <= 0) return;
    const f = ctx.createLinearGradient(x0, y0, x1, y1);
    f.addColorStop(deep ? 1 : 0, '#FFE3A0');
    f.addColorStop(0.45, '#FFC857');
    f.addColorStop(deep ? 0 : 1, '#F5A83C');
    ctx.save();
    ctx.globalAlpha *= a;
    ctx.fillStyle = f;
    ctx.beginPath();
    ctx.moveTo(pts[0], pts[1]);
    ctx.lineTo(pts[2], pts[3]);
    ctx.lineTo(pts[4], pts[5]);
    ctx.lineTo(pts[6], pts[7]);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  });
}
