import { TIERS, type TierId } from '@quantillion/shared';
import { memo, useMemo } from 'react';
import type { TowerGeometry } from './geometry';
import type { LabelPlace, LabelSize } from './labels';
import { Pen, type LineClass } from './pen';
import { mulberry32, range } from './rng';
import { inkWindow, T } from './timeline';
import { BLUE, HAND, INK, INK2, MONO, PAPER, PENCIL, SERIF } from './tokens';

interface Stroke {
  stroke: string;
  w: number;
  o: number;
}
const PENS: Record<LineClass, Stroke> = {
  C: { stroke: PENCIL, w: 0.75, o: 0.78 },
  P: { stroke: '#3F6E9E', w: 0.8, o: 0.95 },
  S: { stroke: INK, w: 0.55, o: 0.5 },
  H: { stroke: INK, w: 0.5, o: 0.58 },
  L3: { stroke: INK, w: 0.5, o: 0.6 },
  L2: { stroke: INK, w: 0.78, o: 0.84 },
  L1b: { stroke: INK, w: 0.65, o: 0.6 },
  L1: { stroke: INK, w: 1.25, o: 0.96 },
  L1c: { stroke: INK, w: 1.6, o: 0.7 },
};
const ORDER: LineClass[] = ['C', 'P', 'S', 'H', 'L3', 'L2', 'L1b', 'L1', 'L1c'];
/** Small drawings get lighter pens, never thinner than half a pixel. */
const SCALE: Record<1 | 2 | 3, number> = { 1: 0.78, 2: 0.8, 3: 1 };

export const HALO = { paintOrder: 'stroke', stroke: PAPER, strokeWidth: 4, strokeLinejoin: 'round' } as const;

/** Ink of one tower, in tower coordinates (0,0 = centre-line on the ground). */
export const TowerInk = memo(function TowerInk({ g }: { g: TowerGeometry }) {
  const paths = useMemo(() => {
    const last = Math.max(1, ...g.ink.filter((p) => g.tier !== 'fattail' || p.s < g.storeys).map((p) => p.e));
    return [...g.ink]
      .sort((a, b) => ORDER.indexOf(a.cls) - ORDER.indexOf(b.cls))
      .map((p) => ({ p, win: inkWindow(p, g.tier, g.storeys, last) }));
  }, [g]);
  return (
    <g fill="none" strokeLinecap="round">
      {paths.map(({ p, win }) => {
        const s = PENS[p.cls];
        return (
          <path
            key={`${p.cls}${p.s}-${p.e}`}
            d={p.d}
            stroke={s.stroke}
            strokeWidth={Math.max(0.5, s.w * SCALE[g.lod])}
            opacity={s.o}
            data-k="draw"
            data-a={win[0]}
            data-b={win[1]}
            data-l={Math.ceil(p.len)}
          />
        );
      })}
    </g>
  );
});

/** Vertical dimension with 45-degree ticks. The hero writes the score on it. */
export function Dimension({ g, number = false }: { g: TowerGeometry; number?: boolean }) {
  const bps = TIERS[g.tier].bps;
  const x = g.dimX;
  const y = g.roofY;
  if (!bps || g.lod === 1) return null;
  const mid = y / 2;
  const showNum = number && -y >= 26;
  const tick = (yy: number) => `M${x - 3} ${yy + 3}L${x + 3} ${yy - 3}`;
  return (
    <g data-k="fade" data-a={T.dimA} data-b={T.dimB}>
      <path
        d={`M${x} 4V${showNum ? mid + 10 : y - 4}${showNum ? `M${x} ${mid - 10}V${y - 4}` : ''}M${x - 4} ${y}H${g.left - 3}`}
        stroke={INK2}
        strokeWidth={0.6}
        fill="none"
      />
      <path d={`${tick(0)}${tick(y)}`} stroke={INK} strokeWidth={1.1} />
      {showNum && (
        <text
          transform={`translate(${x + 3.8} ${mid}) rotate(-90)`}
          textAnchor="middle"
          fontFamily={MONO}
          fontSize={11}
          fill={INK2}
          {...HALO}
          strokeWidth={3}
        >
          {bps}
        </text>
      )}
    </g>
  );
}

/** Tier name and score above the roof. The name waits until the figure has stopped. */
export function RoofLabel({ g, size, at }: { g: TowerGeometry; size: LabelSize; at: LabelPlace }) {
  const def = TIERS[g.tier];
  const ft = g.tier === 'fattail';
  const none = g.tier === 'none';
  const a = none ? 200 : ft ? T.ftCountA : T.countA;
  const b = none ? 380 : ft ? T.ftCountB : T.countB;
  const appears = { 'data-k': 'fade', 'data-a': a, 'data-b': none ? b : a + 160 } as const;
  const named = none
    ? appears
    : ({ 'data-k': 'fade', 'data-a': ft ? T.ftNameA : T.nameA, 'data-b': ft ? T.ftNameB : T.nameB } as const);
  const count = none ? {} : ({ 'data-k': 'count', 'data-a': a, 'data-b': b, 'data-v': def.bps } as const);
  const halo = ft
    ? ({ ...HALO, stroke: '#FBEFF0', strokeWidth: 3, strokeOpacity: 0.55 } as const)
    : ({ ...HALO, strokeWidth: 3.5 } as const);
  if (size === 'compact') {
    return (
      <g {...appears}>
        <text
          x={at.x}
          y={at.y}
          textAnchor={at.anchor}
          fontFamily={MONO}
          fontSize={12}
          fontWeight={600}
          fill={def.ink}
          {...halo}
          {...count}
        >
          {def.bps}
        </text>
      </g>
    );
  }
  const lines = at.words.length;
  return (
    <g textAnchor={at.anchor}>
      <g {...appears}>
        <text
          x={at.x}
          y={at.y - lines * 12 - (size === 'hero' && lines ? 3 : 0)}
          fontFamily={SERIF}
          fontSize={at.big}
          fontWeight={500}
          fill={INK}
          style={{ fontVariantNumeric: 'lining-nums' }}
          {...halo}
          {...count}
        >
          {def.bps}
        </text>
      </g>
      <g {...named}>
        {none && (
          // A small site board on two legs.
          <g transform="rotate(-1.2)" textAnchor="middle">
            <path d="M-20 -21V-3M20 -21V-2" stroke={INK2} strokeWidth={0.9} />
            <rect x={-31} y={-40} width={62} height={19} fill={PAPER} stroke={def.ink} strokeWidth={1} />
            <text y={-26.6} fontFamily={MONO} fontSize={11} fontWeight={600} fill={def.ink}>
              {def.name}
            </text>
          </g>
        )}
        {at.words.map((w, i) => (
          <text
            key={w}
            x={at.x}
            y={at.y - (lines - 1 - i) * 12}
            fontFamily={MONO}
            fontSize={size === 'hero' ? 13 : 11}
            fontWeight={600}
            fill={ft ? '#54298C' : def.ink}
            {...halo}
          >
            {w}
          </text>
        ))}
      </g>
    </g>
  );
}

/** Grid bubble under the ground line: drawn round twice, like a compass that slipped. */
export function Bubble({
  x,
  y,
  r,
  n,
  mode,
}: {
  x: number;
  y: number;
  r: number;
  n: number;
  mode: 'empty' | 'active' | 'built';
}) {
  const col = mode === 'active' ? BLUE : mode === 'built' ? INK : '#76869D';
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r={r} fill={mode === 'active' ? BLUE : PAPER} stroke={col} strokeWidth={mode === 'built' ? 1.2 : 1} />
      {r > 9 && (
        <ellipse
          rx={r + 0.9}
          ry={r - 0.6}
          cx={0.5}
          cy={0.4}
          fill="none"
          stroke={col}
          strokeWidth={0.5}
          opacity={0.6}
          transform={`rotate(${n * 37})`}
        />
      )}
      <text
        y={r > 9 ? 4 : 3.8}
        textAnchor="middle"
        fontFamily={MONO}
        fontSize={r > 9 ? 12 : 11}
        fontWeight={600}
        fill={mode === 'active' ? '#FFFDF8' : mode === 'built' ? INK : '#5B6B82'}
      >
        {n}
      </text>
    </g>
  );
}

/** Dashed oblique footprint of a plot that has not been built. */
export function Footprint({ P, active, lod }: { P: number; active: boolean; lod: 1 | 2 | 3 }) {
  const w = 0.6 * P;
  const dx = Math.min(24, w * 0.3);
  const dy = -dx * 0.55;
  const col = active ? BLUE : '#76869D';
  const flag = lod === 1 ? 15 : lod === 2 ? 30 : 40;
  return (
    <g fill="none" stroke={col}>
      <path
        d={`M${-w / 2} 0H${w / 2}L${w / 2 + dx} ${dy}H${-w / 2 + dx}Z`}
        strokeWidth={active ? 1.3 : 0.8}
        strokeDasharray={lod === 1 ? '3 2' : '6 4'}
        fill={active ? BLUE : 'none'}
        fillOpacity={0.07}
        opacity={active ? 1 : 0.65}
      />
      {active && lod === 1 && <path d={`M0 0V${-flag}`} strokeWidth={1.4} />}
      {active && lod > 1 && (
        <g>
          <path d={`M0 2V${-flag}`} strokeWidth={1.3} strokeLinecap="round" />
          <path
            d={`M0 ${-flag}C7 ${-flag - 3} 13 ${-flag + 3} 21 ${-flag}V${-flag + 16}C13 ${-flag + 19} 7 ${-flag + 13} 0 ${-flag + 16}Z`}
            fill={PAPER}
            strokeWidth={1.1}
          />
          <text
            x={10.5}
            y={-flag + 12.6}
            textAnchor="middle"
            fontFamily={MONO}
            fontSize={12}
            fontWeight={600}
            fill={BLUE}
            stroke="none"
          >
            ?
          </text>
        </g>
      )}
    </g>
  );
}

/** Ground line: heavy, doubled, with ticks of earth hatching under the built plots. */
export const Ground = memo(function Ground({
  x0,
  x1,
  y,
  lod,
  spots,
}: {
  x0: number;
  x1: number;
  y: number;
  lod: 1 | 2 | 3;
  spots: string;
}) {
  const { main, second, earth } = useMemo(() => {
    const pen = new Pen(mulberry32(77));
    pen.seg('L1', 0, 0, x0, y, x1, y, 6, 8, 0.5);
    pen.seg('L1b', 0, 0, x0, y + 1.5, x1, y + 0.9, 14, 3, 1);
    const r = mulberry32(5);
    if (lod > 1) {
      for (const s of spots ? spots.split(',') : []) {
        const c = Number(s);
        for (let i = 0; i < (lod === 3 ? 11 : 7); i++) {
          const x = c + i * 3.4 + range(r, -0.7, 0.7);
          pen.seg('H', 0, 0, x, y + 2.4, x - range(r, 4, 7), y + range(r, 6, 10));
        }
      }
    }
    const get = (c: string) => [...pen.groups.values()].find((p) => p.cls === c)?.d ?? '';
    return { main: get('L1'), second: get('L1b'), earth: get('H') };
  }, [x0, x1, y, lod, spots]);
  return (
    <g fill="none" stroke={INK} strokeLinecap="round">
      <path d={main} strokeWidth={lod === 1 ? 1.3 : 1.8} />
      <path d={second} strokeWidth={0.6} opacity={0.5} />
      {earth && <path d={earth} strokeWidth={0.6} opacity={0.55} />}
    </g>
  );
});

/** Handwritten margin note with a short leader. */
export function Note({
  x,
  y,
  children,
  to,
  anchor = 'start',
}: {
  x: number;
  y: number;
  children: string;
  to?: string;
  anchor?: 'start' | 'middle' | 'end';
}) {
  return (
    <g>
      {to && <path d={to} fill="none" stroke={PENCIL} strokeWidth={0.8} strokeLinecap="round" />}
      <text
        x={x}
        y={y}
        textAnchor={anchor}
        fontFamily={HAND}
        fontSize={14}
        fill="#3F6A95"
        transform={`rotate(-3 ${x} ${y})`}
        {...HALO}
        strokeWidth={3}
      >
        {children}
      </text>
    </g>
  );
}

export const tierBps = (t: TierId) => TIERS[t].bps;
