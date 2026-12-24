import type { TierId } from '@quantillion/shared';
import type { InkPath } from './pen';
import { clamp } from './rng';

/** Every reveal time in one place, ms. See PLAN-visual section 8. */
export const T = {
  boxA: 0,
  boxB: 250,
  inkA: 150,
  inkB: 850,
  washA: 600,
  washB: 1300,
  sideA: 1100,
  sideB: 1400,
  dimA: 1100,
  dimB: 1400,
  crossA: 1250,
  crossB: 1400,
  crossC: 1500,
  crossD: 1680,
  // Tier name and figure come together, once the tower stands: an earlier figure would give the tier away.
  countA: 1400,
  countB: 1700,
  avgA: 1300,
  avgB: 1600,
  nameA: 1400,
  nameB: 1750,
  end: 1800,
  // Fat Tail coda
  spireA: 1250,
  spireB: 2000,
  bloomA: 1300,
  bloomB: 2500,
  litA: 1800,
  litB: 2550,
  ftCrossA: 1950,
  ftCrossB: 2100,
  ftCrossC: 2300,
  ftCrossD: 2500,
  ftCountA: 2050,
  ftCountB: 2450,
  ftNameA: 2050,
  ftNameB: 2500,
  ftEnd: 2800,
  noneEnd: 400,
  fade: 150,
  /** The average line drawn across the finished sheet (results). */
  avgDraw: 950,
  specimenEnd: 1550,
} as const;

export const revealMs = (tier: TierId) => (tier === 'none' ? T.noneEnd : tier === 'fattail' ? T.ftEnd : T.end);

/** cubic-bezier(.2,.8,.2,1), solved numerically. */
export function ease(x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  let t = x;
  for (let i = 0; i < 6; i++) {
    const u = 1 - t;
    const f = 3 * u * u * t * 0.2 + 3 * u * t * t * 0.2 + t * t * t - x;
    const d = 3 * u * u * 0.2 + 6 * u * t * 0 + 3 * t * t * 0.8;
    t = clamp(t - f / (d || 1), 0, 1);
  }
  const u = 1 - t;
  return 3 * u * u * t * 0.8 + 3 * u * t * t + t * t * t;
}
export const span = (t: number, a: number, b: number) => clamp((t - a) / (b - a), 0, 1);

/** Strength of the finished towers while a new one of `duration` ms goes up: they step back, then the sheet is whole. */
export const rest = (t: number, duration: number) =>
  duration < 1000 ? 1 : 1 - 0.6 * ease(span(t, 0, 260)) * (1 - span(t, duration - 420, duration - 20));

/** When an ink group is drawn. Storeys stack from the ground; the spire waits for the crown. */
export function inkWindow(p: InkPath, tier: TierId, storeys: number, lastStorey: number): [number, number] {
  if (tier === 'none') return [p.s * 110, 200 + p.e * 90];
  if (p.cls === 'C') {
    if (tier === 'fattail' && p.s >= storeys) return [T.spireA, T.spireA + 500];
    const a = (p.s / Math.max(1, lastStorey)) * 60;
    return [a, a + 190];
  }
  if (tier === 'fattail' && p.s >= storeys) {
    const k = p.s - storeys;
    return [T.spireA + k * 200, Math.min(T.spireB, T.spireA + 300 + k * 450)];
  }
  if (p.cls === 'S') {
    const a = T.sideA + (p.s / Math.max(1, lastStorey)) * 170;
    return [a, a + 130];
  }
  const step = Math.min(40, 520 / Math.max(1, lastStorey));
  const lag = p.cls === 'H' ? 60 : p.cls === 'L3' ? 25 : 0;
  const a = T.inkA + p.s * step + lag;
  return [a, Math.min(T.inkB, a + 120 + (p.e - p.s) * step)];
}
