import { mulberry32 } from './rng';

export const N = 512;
const MASK = N - 1;

/** Tileable fractal value noise, 0..1, built by separable upsampling of small lattices (a few ms). */
function fbm(seed: number, baseCell: number, octaves: number, gain: number): Float32Array {
  const out = new Float32Array(N * N);
  const rng = mulberry32(seed);
  let amp = 1;
  for (let o = 0; o < octaves; o++) {
    const cell = baseCell >> o;
    if (cell < 1) break;
    const n = N / cell;
    const lat = new Float32Array(n * n);
    for (let i = 0; i < lat.length; i++) lat[i] = rng() - 0.5;
    const w = new Float32Array(cell);
    for (let i = 0; i < cell; i++) {
      const t = i / cell;
      w[i] = t * t * (3 - 2 * t);
    }
    const row = new Float32Array(n + 1);
    for (let y = 0; y < N; y++) {
      const gy = (y / cell) | 0;
      const ty = w[y % cell]!;
      const r0 = gy * n;
      const r1 = ((gy + 1) % n) * n;
      for (let x = 0; x < n; x++) row[x] = (lat[r0 + x]! * (1 - ty) + lat[r1 + x]! * ty) * amp;
      row[n] = row[0]!;
      let k = y * N;
      for (let gx = 0; gx < n; gx++) {
        const a = row[gx]!;
        const d = row[gx + 1]! - a;
        for (let i = 0; i < cell; i++) out[k++]! += a + d * w[i]!;
      }
    }
    amp *= gain;
  }
  // Stretch to 0..1 around the mean with a soft clamp, so thresholds mean the same for every field.
  let sum = 0;
  for (let i = 0; i < out.length; i++) sum += out[i]! * out[i]!;
  const sd = Math.sqrt(sum / out.length) || 1;
  for (let i = 0; i < out.length; i++) {
    const v = 0.5 + (out[i]! / sd) * 0.21;
    out[i] = v < 0 ? 0 : Math.min(v, 1);
  }
  return out;
}

export interface Fields {
  a: Float32Array;
  b: Float32Array;
  /** Paper tooth: fine and high contrast. */
  g: Float32Array;
}
let cached: Fields | null = null;
export function fields(): Fields {
  cached ??= { a: fbm(11, 64, 6, 0.52), b: fbm(977, 64, 6, 0.5), g: fbm(4242, 4, 3, 0.8) };
  return cached;
}
/** Nearest sample; x and y are in texels, any sign. */
export const at = (f: Float32Array, x: number, y: number): number =>
  f[((Math.floor(y) & MASK) << 9) | (Math.floor(x) & MASK)]!;
