import type { TierDef } from '@quantillion/shared';
import { ACCENT, at, clamp, fields, stream } from '../../art';

type Ln = readonly [number, number, number];
const ln = (hex: string): Ln =>
  [1, 3, 5].map((i) => Math.log(Math.max(6, Number.parseInt(hex.slice(i, i + 2), 16)) / 255)) as unknown as Ln;
/** --paper */
const PAPER_RGB = [246, 244, 238] as const;
const BLOOM = [ln('#B8A1DE'), ln('#EE9DB0'), ln('#F2B38A')] as const;

/** Blends along x, so long bristle streaks have soft ends instead of steps. */
const streak = (f: Float32Array, x: number, y: number) => {
  const x0 = Math.floor(x);
  const t = x - x0;
  return at(f, x0, y) * (1 - t) + at(f, x0 + 1, y) * t;
};

/** Colour strength by tier order: pale glass for Obvious, saturated ink-blue for Very rare. */
const DEPTH = [0, 1, 1.05, 1, 0.95, 1.25, 0.8];

export interface StrokeSpec {
  def: TierDef;
  seed: string;
  /** CSS px: the stroke itself and the canvas height. */
  length: number;
  height: number;
  dpr: number;
}

/**
 * One pull of a flat brush in the tier's own pigment, mixed like the towers (art/wash.ts): density per pixel,
 * colour = pigment ^ density, a dark rim where the paint dried and a dry end. The Jackpot grows a little fatter and
 * turns warm toward its end. No paint lies past `length`: the end is a reading.
 */
export function paintStroke(canvas: HTMLCanvasElement, { def, seed, length, height, dpr }: StrokeSpec) {
  const w = Math.round(length * dpr);
  const h = Math.round(height * dpr);
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx || w < 1 || h < 1) return;
  const { a: A, b: B, g: G } = fields();
  const r = stream(seed, 61);
  const ox = r() * 512;
  const oy = r() * 512;
  const [p0, p1] = [ln(def.wash[0]), ln(def.wash[1])];
  const [a0, a1] = [ln(ACCENT[def.id][0]), ln(ACCENT[def.id][1])];
  const jackpot = def.id === 'jackpot';
  const depth = DEPTH[def.order]!;
  const img = ctx.createImageData(w, h);
  const px = img.data;
  const mid = height / 2;
  for (let i = 0; i < w; i++) {
    const x = (i + 0.5) / dpr;
    const f = x / Math.max(1, length);
    const tail = jackpot ? clamp((f - 0.62) / 0.38, 0, 1.2) : 0;
    const half = jackpot ? 2.6 + 3 * tail ** 1.7 : 2.9;
    const sway = (at(A, x * 0.22 + ox, oy) - 0.5) * 1.8;
    for (let j = 0; j < h; j++) {
      const y = (j + 0.5) / dpr;
      const n = at(A, x * 1.3 + ox, y * 1.7 + oy) - 0.5;
      const m = at(B, x * 0.5 + oy, y * 0.8 + ox);
      const grain = at(G, x * 1.9, y * 1.9);
      // Distance to the edge of the paint, bent by the paper.
      const rough = jackpot ? 1.8 + tail * 3 : 1.9;
      const dy = half - Math.abs(y - mid - sway) + n * rough;
      const d = Math.min(dy, (length - x) * 1.6, x + 2 + n * 3);
      if (d <= 0) continue;
      // Streaks left by the bristles get longer toward the dry end.
      const bristle = 0.75 * streak(G, x * 0.06 + ox, y * 0.9 + oy) + 0.25 * grain;
      const dry = jackpot ? 0 : clamp(1 - (length - x) / 60, 0, 1) * 0.42;
      const hold = dry === 0 ? 1 : clamp((bristle - dry) * 7 + 0.5, 0, 1);
      const rim = Math.exp(-d * 1.6) * 0.45;
      let v = depth * (0.62 + 0.62 * m + rim) + (grain - 0.5) * 0.22;
      const k = clamp(f * 0.9 + (m - 0.5) * 0.9, 0, 1);
      const q = clamp((at(B, x * 0.33 + 90, y * 0.6 + oy) - 0.52) * 3.4, 0, 0.75);
      const acc = m > 0.5 ? a0 : a1;
      const warm = jackpot ? clamp((f - 0.66 + n * 0.22) / 0.2, 0, 1) : 0;
      let cr = (p0[0] * (1 - k) + p1[0] * k) * (1 - q) + acc[0] * q;
      let cg = (p0[1] * (1 - k) + p1[1] * k) * (1 - q) + acc[1] * q;
      let cb = (p0[2] * (1 - k) + p1[2] * k) * (1 - q) + acc[2] * q;
      if (warm > 0) {
        const z = clamp((f - 0.72) / 0.26 + (m - 0.5) * 1.1, 0, 1) * 2;
        const z0 = BLOOM[Math.min(1, Math.floor(z))]!;
        const z1 = BLOOM[Math.min(2, Math.floor(z) + 1)]!;
        const u = z - Math.floor(z);
        cr = cr * (1 - warm) + (z0[0] * (1 - u) + z1[0] * u) * warm;
        cg = cg * (1 - warm) + (z0[1] * (1 - u) + z1[1] * u) * warm;
        cb = cb * (1 - warm) + (z0[2] * (1 - u) + z1[2] * u) * warm;
        v = v * (1 - warm) + warm * (0.5 + 0.7 * m + rim * 0.9);
      }
      v = Math.max(0, v);
      const o = (j * w + i) * 4;
      // Mixed with the paper here: a blend mode would cost the whole window a pass on every frame of the reveal.
      px[o] = PAPER_RGB[0] * Math.exp(cr * v);
      px[o + 1] = PAPER_RGB[1] * Math.exp(cg * v);
      px[o + 2] = PAPER_RGB[2] * Math.exp(cb * v);
      px[o + 3] = 255 * clamp(d * 0.9, 0, 1) * hold;
    }
  }
  ctx.putImageData(img, 0, 0);
}
