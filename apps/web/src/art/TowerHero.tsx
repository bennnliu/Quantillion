import { formatMoney, MAX_PROFIT_PER_ROUND, SCORING_TIER_IDS, TIERS } from '@quantillion/shared';
import { useMemo, useRef } from 'react';
import { towerGeometry } from './geometry';
import { labelOptions } from './labels';
import { spread } from './layout';
import { deviceRatio, paintRising, paintStatic, sizeCanvas } from './paintCanvas';
import { Dimension, Ground, RoofLabel, TowerInk } from './parts';
import { clamp } from './rng';
import { revealMs, T } from './timeline';
import { BLUE, INK, INK3, MONO, PENCIL, RULE } from './tokens';
import type { TowerHeroProps } from './types';
import { useBuild } from './useBuild';

/** Width of the axis: a tick and "$1,000". */
const AXIS = 56;
/** Room above the $1,000 datum (spire, label) and below the ground, as used by TowerHero. */
export const heroSize = (heightPx: number) => {
  const u = heightPx / MAX_PROFIT_PER_ROUND;
  const P = clamp(560 * u, 96, 176);
  return { u, P, w: Math.round(P * 1.5 + 28 + AXIS), h: Math.round(heightPx * 1.29 + 22) };
};

export function TowerHero(p: TowerHeroProps) {
  const { u, P, w, h } = heroSize(p.heightPx);
  const canvas = useRef<HTMLCanvasElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const g = useMemo(
    () => towerGeometry({ tier: p.tier, seed: p.seed, u, pitch: P, lod: u >= 0.15 ? 3 : 2 }),
    [p.tier, p.seed, u, P],
  );
  const cx = Math.round(P * 0.78);
  const gy = h - 18;
  const ax = w - AXIS;
  const def = TIERS[p.tier];
  const y100 = gy - MAX_PROFIT_PER_ROUND * u;

  useBuild({
    key: p.animate ? `hero|${p.tier}|${p.seed}` : null,
    ready: true,
    layout: g,
    duration: revealMs(p.tier),
    skipToken: p.skipToken,
    reducedMotion: p.reducedMotion,
    root: svg,
    paint: (t) => {
      const c = canvas.current;
      if (!c) return;
      const dpr = deviceRatio();
      const ctx = sizeCanvas(c, w, h, dpr, 40, 64);
      if (!ctx) return;
      const at = { g, x: cx, y: gy };
      if (t === null) paintStatic(ctx, [at], dpr);
      else paintRising(ctx, at, dpr, t);
    },
    onDone: p.onDone,
  });

  const levels = [...SCORING_TIER_IDS].reverse().map((id) => TIERS[id].profit);
  const ys = spread(levels.map((b) => ({ y: gy - b * u, gap: 12 })));
  const jackpot = p.tier === 'jackpot';
  const tm = jackpot
    ? [T.jackpotCrossA, T.jackpotCrossB, T.jackpotCrossC, T.jackpotCrossD]
    : [T.crossA, T.crossB, T.crossC, T.crossD];
  const ry = gy + g.roofY;
  // Figure and name need 45 px above the roof. A small Jackpot has less: then the figure alone, in the small size.
  const label = jackpot && ry < 45 ? 'compact' : 'hero';
  return (
    // The sky may spill sideways to the edge of the parent, never past it (no horizontal scroll).
    <div className="q-art" style={{ width: '100%', overflowX: 'clip', overflowY: 'visible' }}>
      <div style={{ position: 'relative', width: w, height: h, marginInline: 'auto' }}>
        <canvas
          ref={canvas}
          aria-hidden
          style={{ position: 'absolute', left: -64, top: -40, width: w + 128, height: h + 40, pointerEvents: 'none' }}
        />
        <svg
          ref={svg}
          data-build=""
          width={w}
          height={h}
          viewBox={`0 0 ${w} ${h}`}
          role="img"
          aria-label={`${def.name}, ${formatMoney(def.profit)}. ${def.structure}, ${def.floors} floors.`}
          style={{ position: 'absolute', inset: 0, overflow: 'visible' }}
        >
          <g fontFamily={MONO} fontSize={11}>
            <path d={`M${ax} ${gy + 6}V${y100 - 10}`} stroke={RULE} />
            <path d={levels.map((b) => `M${ax - 4} ${gy - b * u}H${ax + 4}`).join('')} stroke={INK} strokeWidth={1.1} />
            <path
              d={levels.map((b, i) => `M${ax + 4} ${gy - b * u}L${ax + 10} ${ys[i]}`).join('')}
              stroke={RULE}
              strokeWidth={0.7}
              fill="none"
            />
            <path d={`M8 ${y100}H${ax}`} stroke={PENCIL} strokeWidth={0.7} strokeDasharray="1.5 4" />
            {levels.map((b, i) => (
              <text
                key={b}
                x={ax + 14}
                y={ys[i]! + 3.8}
                fill={b === def.profit ? INK : INK3}
                fontWeight={b === def.profit ? 600 : 400}
              >
                {formatMoney(b)}
              </text>
            ))}
          </g>
          {!jackpot && (
            <path
              d={`M${cx} ${ry + (g.topY - g.roofY) - (g.tier === 'miss' ? 80 : 52)}V${y100 - 8}`}
              stroke={PENCIL}
              strokeWidth={0.8}
              strokeDasharray="12 3 2 3"
              visibility={ry + (g.topY - g.roofY) - 52 > y100 ? undefined : 'hidden'}
            />
          )}
          <Ground x0={14} x1={ax} y={gy} lod={3} spots={`${cx - P * 0.2}`} />
          <g transform={`translate(${cx} ${gy})`}>
            <TowerInk g={g} />
            <Dimension g={g} number />
            <RoofLabel g={g} size={label} at={labelOptions(g, label)[0]!} />
          </g>
          {def.profit > 0 && (
            <g data-k="cross" data-a={tm[0]} data-b={tm[1]} data-c={tm[2]} data-d={tm[3]} visibility="hidden">
              <path d={`M6 ${ry}H${ax}`} stroke={BLUE} strokeWidth={1.1} strokeDasharray="5 3" />
              <path d={`M${ax} ${ry}l9 -9h47v18h-47z`} fill={BLUE} />
              <text x={ax + 13} y={ry + 4} fontFamily={MONO} fontSize={12} fontWeight={600} fill="#FFFDF8">
                {formatMoney(def.profit)}
              </text>
            </g>
          )}
        </svg>
      </div>
    </div>
  );
}
