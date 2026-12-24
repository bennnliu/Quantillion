import { MAX_PROFIT_PER_ROUND, TIERS } from '@quantillion/shared';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { skylineLayout } from '../../art/layout';
import { mulberry32 } from '../../art/rng';
import type { SkylineProps, SkylineTower } from '../../art/types';

/** Profit at which the envelope steps back, as shares of the plot. */
const STEPS = [
  { to: TIERS.consensus.profit, w: 0.66 },
  { to: TIERS.edge.profit, w: 0.5 },
  { to: TIERS.darkpool.profit, w: 0.4 },
  { to: MAX_PROFIT_PER_ROUND, w: 0.28 },
] as const;
const LEVELS = [TIERS.crowded.profit, TIERS.offindex.profit, TIERS.edge.profit, TIERS.darkpool.profit];

/** A pencil line that runs past both ends, never quite straight. */
function pencil(r: () => number, x1: number, y1: number, x2: number, y2: number, over: number): string {
  const n = Math.hypot(x2 - x1, y2 - y1) || 1;
  const [ux, uy] = [(x2 - x1) / n, (y2 - y1) / n];
  const a = over * (0.5 + r());
  const b = over * (0.5 + r());
  const bow = (r() - 0.5) * 1.6;
  const f = (v: number) => v.toFixed(1);
  return `M${f(x1 - ux * a)} ${f(y1 - uy * a)}Q${f((x1 + x2) / 2 - uy * bow)} ${f((y1 + y2) / 2 + ux * bow)} ${f(x2 + ux * b)} ${f(y2 + uy * b)}`;
}

/**
 * What may still be built: on every open plot the largest building the sheet allows, $1,000 tall, in construction pencil.
 * It stands behind the skyline and uses the same coordinates.
 */
export function Massing(props: { towers: readonly SkylineTower[]; size: SkylineProps['size'] }) {
  const root = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  const { size } = props;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `size` changes the box from outside, before the next paint.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const read = () => {
      const [width, height] = [el.clientWidth, el.clientHeight];
      if (width > 0 && height > 0) setBox((b) => (b?.width === width && b.height === height ? b : { width, height }));
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, [size]);
  return (
    <div className="stage-massing" ref={root} aria-hidden="true">
      {box ? <Envelopes {...props} {...box} /> : null}
    </div>
  );
}

function Envelopes({
  towers,
  size,
  width,
  height,
}: {
  towers: readonly SkylineTower[];
  size: SkylineProps['size'];
  width: number;
  height: number;
}) {
  const l = useMemo(() => skylineLayout(size, width, height), [size, width, height]);
  const shapes = useMemo(
    () =>
      l.cx.map((_, index) => {
        const r = mulberry32(0x5e7 + index * 97);
        const over = size === 'full' ? 9 : size === 'compact' ? 4 : 2;
        const y = (profit: number) => -profit * l.u;
        const P = size === 'mini' ? Math.min(l.P, l.u * 640) : l.P;
        const dx = Math.min(22, P * 0.12);
        const dy = dx * -0.55;
        const lines: string[] = [];
        const faces: string[] = [];
        let from = 0;
        for (const s of STEPS) {
          const h = (P * s.w) / 2;
          const [b, t] = [y(from), y(s.to)];
          faces.push(`M${-h} ${b}V${t}l${dx} ${dy}H${h + dx}V${b + dy}L${h} ${b}Z`);
          lines.push(
            pencil(r, -h, b, -h, t, over),
            pencil(r, h, b, h, t, over),
            pencil(r, -h, t, h, t, over),
            pencil(r, h + dx, b + dy, h + dx, t + dy, over / 2),
            pencil(r, -h, t, -h + dx, t + dy, 1),
            pencil(r, h, t, h + dx, t + dy, 1),
            pencil(r, -h + dx, t + dy, h + dx, t + dy, over / 2),
          );
          from = s.to;
        }
        const floors = LEVELS.map((profit) => {
          const h = (P * STEPS.find((s) => profit <= s.to)!.w) / 2;
          return pencil(r, -h, y(profit), h, y(profit), 2);
        });
        return { lines: lines.join(''), faces: faces.join(''), floors: floors.join('') };
      }),
    [l, size],
  );
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <defs>
        {/* The higher, the less certain. */}
        <linearGradient
          id="massing-wash"
          gradientUnits="userSpaceOnUse"
          x1="0"
          x2="0"
          y1="0"
          y2={-MAX_PROFIT_PER_ROUND * l.u}
        >
          <stop offset="0" stopColor="#7FA9D8" stopOpacity="0.42" />
          <stop offset="0.5" stopColor="#9DBCE0" stopOpacity="0.2" />
          <stop offset="1" stopColor="#C9D9EA" stopOpacity="0.05" />
        </linearGradient>
      </defs>
      {towers.map((t) => {
        const s = shapes[t.index];
        if (t.state === 'built' || !s) return null;
        const active = t.state === 'active';
        return (
          <g
            key={t.index}
            data-active={active || undefined}
            transform={`translate(${l.cx[t.index]!.toFixed(1)} ${l.groundY})`}
          >
            <path d={s.faces} fill="url(#massing-wash)" opacity={active ? 1 : 0.42} />
            <path d={s.lines} fill="none" stroke="#4F7FAE" strokeWidth={0.8} opacity={active ? 0.75 : 0.34} />
            {active ? (
              <path d={s.floors} fill="none" stroke="#4F7FAE" strokeWidth={0.6} opacity={0.6} strokeDasharray="5 4" />
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}
