import type { TowerGeometry } from './geometry';
import { clamp } from './rng';
import { ease, span, T } from './timeline';
import { bloomFor, bloomReady, paintLit, type WashBitmap, washFor, washReady } from './wash';

export interface Placed {
  g: TowerGeometry;
  x: number;
  y: number;
}

export const deviceRatio = () => clamp(typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1, 1, 2);

export function sizeCanvas(
  c: HTMLCanvasElement,
  w: number,
  h: number,
  dpr: number,
  bleed = 0,
  side = 0,
): CanvasRenderingContext2D | null {
  const pw = Math.round((w + side * 2) * dpr);
  const ph = Math.round((h + bleed) * dpr);
  if (c.width !== pw || c.height !== ph) {
    c.width = pw;
    c.height = ph;
  }
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, side * dpr, bleed * dpr);
  ctx.clearRect(-side, -bleed, w + side * 2, h + bleed);
  return ctx;
}

/** Half the width of the coloured sky of a Fat Tail (paintBloom), 0 for the others. */
export const skyWidth = (g: TowerGeometry) => (g.tier === 'fattail' ? clamp(-g.roofY * 0.41, 34, 150) * 1.9 : 0);

/**
 * The part of the sheet that the paint of one tower can touch, in sheet coordinates. Whole pixels. The canvas of a
 * running build is no larger than this, so a frame costs the size of a tower and not the size of the window.
 */
export function towerArea({ g, x, y }: Placed, l: { w: number; h: number }, bleed: number) {
  const sky = skyWidth(g);
  const x0 = Math.floor(x - Math.max(sky, -g.left + 46));
  const y0 = Math.floor(Math.max(-bleed, y + g.roofY - Math.max(sky, 46)));
  return { x: x0, y: y0, w: Math.ceil(x + Math.max(sky, g.right + 46)) - x0, h: Math.ceil(Math.min(l.h, y + 28)) - y0 };
}

const put = (ctx: CanvasRenderingContext2D, b: WashBitmap | null, p: Placed) => {
  // Whole device pixels, so a cached bitmap is copied and never resampled.
  if (!b) return;
  const d = ctx.getTransform().a;
  ctx.drawImage(b.canvas, Math.round((p.x + b.x) * d) / d, Math.round((p.y + b.y) * d) / d, b.w, b.h);
};

/** `only`: draw what is in the cache and leave the rest for a later frame. */
export function paintStatic(ctx: CanvasRenderingContext2D, list: readonly Placed[], dpr: number, only = false) {
  for (const p of list) if (!only || bloomReady(p.g, dpr)) put(ctx, bloomFor(p.g, dpr), p);
  for (const p of list) {
    if (only && !washReady(p.g, dpr)) continue;
    put(ctx, washFor(p.g, dpr), p);
    lit(ctx, p, () => 1);
  }
}

function lit(ctx: CanvasRenderingContext2D, p: Placed, on: (i: number, n: number) => number) {
  if (p.g.tier !== 'fattail') return;
  ctx.save();
  ctx.translate(p.x, p.y);
  paintLit(ctx, p.g, on);
  ctx.restore();
}

/** One frame of a tower whose wash is rising: a wavy waterline with a paler band running ahead of it. */
export function paintRising(
  ctx: CanvasRenderingContext2D,
  p: Placed,
  dpr: number,
  t: number,
  washA: number = T.washA,
  washB: number = T.washB,
) {
  const { g } = p;
  if (g.tier === 'fattail') {
    const b = ease(span(t, T.bloomA, T.bloomB));
    if (b > 0) {
      ctx.save();
      ctx.globalAlpha = b;
      put(ctx, bloomFor(g, dpr), p);
      ctx.restore();
    }
  }
  const q = span(t, washA, washB);
  if (q <= 0) return;
  const w = washFor(g, dpr);
  if (!w) return;
  if (q >= 1) put(ctx, w, p);
  else {
    const e = 1 - (1 - q) ** 1.7;
    const amp = 7;
    const level = w.y + w.h + amp - e * (w.h + amp * 2 + 22);
    const right = p.x + w.x + w.w;
    const wave = (y0: number, ph: number, k: number) =>
      y0 + p.y + Math.sin(k * 9 + ph + t / 190) * amp * 0.6 + Math.sin(k * 23 + ph * 2) * amp * 0.4;
    const N = 16;
    const band = (top: number, bottom: number | null, a: number) => {
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i <= N; i++) ctx.lineTo(p.x + w.x + (w.w * i) / N, wave(top, bottom === null ? 4 : 1, i / N));
      if (bottom === null) {
        ctx.lineTo(right, p.y + w.y + w.h);
        ctx.lineTo(p.x + w.x, p.y + w.y + w.h);
      } else for (let i = N; i >= 0; i--) ctx.lineTo(p.x + w.x + (w.w * i) / N, wave(bottom, 4, i / N));
      ctx.closePath();
      ctx.clip();
      ctx.globalAlpha = a;
      put(ctx, w, p);
      ctx.restore();
    };
    band(level, level + 20, 0.4);
    band(level + 20, null, 1);
  }
  lit(ctx, p, (i, n) =>
    ease(span(t, T.litA + (i / n) * (T.litB - T.litA - 160), T.litA + (i / n) * (T.litB - T.litA - 160) + 160)),
  );
}
