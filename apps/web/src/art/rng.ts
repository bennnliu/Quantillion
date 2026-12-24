export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tower seeds are 8 hex characters. Anything else still gives a stable number. */
export function seedNumber(seed: string): number {
  const n = Number.parseInt(seed, 16);
  if (Number.isFinite(n)) return n >>> 0;
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** Independent stream per concern, so a change of detail level never reshuffles the massing. */
export function stream(seed: string, salt: number): Rng {
  const r = mulberry32(seedNumber(seed) ^ Math.imul(salt + 1, 0x9e3779b1));
  r();
  return r;
}

export const range = (r: Rng, a: number, b: number) => a + (b - a) * r();
export const pick = <T>(r: Rng, xs: readonly T[]): T => xs[Math.min(xs.length - 1, Math.floor(r() * xs.length))]!;
export const clamp = (v: number, a: number, b: number) => (v < a ? a : Math.min(v, b));
