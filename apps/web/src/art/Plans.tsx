import { MAX_PROFIT_PER_ROUND, PROFIT_PER_FLOOR, SCORING_TIER_IDS, TIERS } from '@quantillion/shared';
import { memo, useId, useMemo } from 'react';
import type { SkylineLayout } from './layout';
import { Pen } from './pen';
import { clamp, pick, type Rng, range, stream } from './rng';
import { BLUE, PENCIL } from './tokens';

/** One box of a pencil study: shares of the plot, dollars above the ground. */
interface Block {
  x0: number;
  x1: number;
  a: number;
  b: number;
  /** Corner to corner on the façade, this many times. */
  brace?: number;
}
interface Study {
  blocks: Block[];
  /** A needle from here to here, in dollars. */
  mast?: [number, number];
}
const box = (c: number, w: number, a: number, b: number, brace = 0): Block => ({
  x0: c - w / 2,
  x1: c + w / 2,
  a,
  b,
  brace,
});

/** What an architect might try on a free plot. Every one is another building, so that a row of them is a town. */
const STUDIES: ReadonlyArray<(r: Rng) => Study> = [
  // Setbacks to one side.
  (r) => {
    const s = r() < 0.5 ? -1 : 1;
    return { blocks: [box(0, 0.68, 0, 150), box(0.05 * s, 0.48, 150, 600), box(0.1 * s, 0.34, 600, 850)] };
  },
  // Slab, braced over its full height.
  (r) => ({ blocks: [box(0, 0.7, 0, 100), box(range(r, -0.06, 0.06), 0.42, 100, 800, 4)] }),
  // Twins of unequal height with a bridge.
  (r) => {
    const [p, q] = r() < 0.5 ? [900, 650] : [600, 850];
    return { blocks: [box(-0.2, 0.25, 0, p), box(0.17, 0.25, 0, q), box(-0.01, 0.12, 350, 450)] };
  },
  // Steps on both sides.
  () => ({
    blocks: [box(0, 0.72, 0, 200), box(0, 0.56, 200, 400), box(0, 0.4, 400, 600), box(0, 0.24, 600, 750)],
    mast: [750, 900],
  }),
  // Needle on a broad foot.
  () => ({ blocks: [box(0, 0.66, 0, 150), box(0, 0.3, 150, 800, 3), box(0, 0.18, 800, 900)], mast: [900, 1000] }),
  // Tower beside a low hall.
  (r) => {
    const s = r() < 0.5 ? -1 : 1;
    return { blocks: [box(-0.17 * s, 0.38, 0, 300), box(0.2 * s, 0.32, 0, 700, 2)] };
  },
];
/** The largest building the sheet allows: the plot that is being played. */
const ENVELOPE: Study = {
  blocks: [box(0, 0.68, 0, 100), box(0, 0.5, 100, 600, 2), box(0, 0.4, 600, 850, 1), box(0, 0.27, 850, 1000)],
};

/**
 * The first wash: one puddle of thin colour over the lower storeys, wider than the walls and higher where the brush
 * went up. It is only a hint; the glass is painted when the tower is built.
 */
function puddle(study: Study, r: Rng, l: SkylineLayout, P: number, strong: boolean): string {
  const top = (strong ? range(r, 560, 640) : range(r, 230, 420)) * l.u;
  const foot = study.blocks[0]!;
  const [a, b] = [
    Math.min(...study.blocks.map((k) => k.x0)) * P - 3,
    Math.max(...study.blocks.map((k) => k.x1)) * P + 12,
  ];
  const inner = study.blocks[1] ?? foot;
  const pts: Array<[number, number]> = [];
  const side = (x: number, y0: number, y1: number, out: number) => {
    const n = 5;
    for (let i = 0; i <= n; i++) pts.push([x + out * range(r, -3, 7), y0 + ((y1 - y0) * i) / n]);
  };
  const shoulder = -foot.b * l.u * 1.1;
  side(a, 2, shoulder, -1);
  side(inner.x0 * P, shoulder - 6, -top, -1);
  for (let i = 1; i < 5; i++)
    pts.push([(inner.x0 + ((inner.x1 - inner.x0) * i) / 5) * P + 6, -top - range(r, -16, 26) * (strong ? 1 : 0.7)]);
  side(inner.x1 * P + 10, -top, shoulder - 6, 1);
  side(b, shoulder, 2, 1);
  // Smooth through the middles, so that no point shows as a corner.
  const mid = (i: number) => {
    const [p, q] = [pts[i % pts.length]!, pts[(i + 1) % pts.length]!];
    return `${((p[0] + q[0]) / 2).toFixed(1)} ${((p[1] + q[1]) / 2).toFixed(1)}`;
  };
  return `M${mid(0)}${pts.map((_, i) => `Q${pts[(i + 1) % pts.length]!.map((v) => v.toFixed(1)).join(' ')} ${mid(i + 1)}`).join('')}Z`;
}

interface Lines {
  /** Edges, floors and bays, what is seen through the glass, setting-out lines. */
  edge: string;
  grid: string;
  back: string;
  setting: string;
  face: string;
  wash: string;
}

function draw(study: Study, r: Rng, l: SkylineLayout, P: number, strong: boolean): Lines {
  const fine = l.size === 'full';
  const pen = new Pen(r, fine ? 1 : 0.5);
  const y = (v: number) => -v * l.u;
  const face: string[] = [];
  const seg = (cls: 'L1' | 'L2' | 'L3' | 'C', x0: number, y0: number, x1: number, y1: number, over = 0) =>
    pen.seg(cls, 0, 0, x0, y0, x1, y1, over * range(r, 0.5, 1.4), over * range(r, 0.5, 1.4), 0.6);
  const run = fine ? 9 : l.size === 'compact' ? 4 : 2;
  for (const k of study.blocks) {
    const [x0, x1, y0, y1] = [k.x0 * P, k.x1 * P, y(k.a), y(k.b)];
    const dx = Math.min(20, P * 0.14, (x1 - x0) * 0.4);
    const dy = dx * -0.55;
    face.push(`M${x0} ${y0}V${y1}l${dx} ${dy}H${x1 + dx}V${y0 + dy}L${x1} ${y0}Z`);
    seg('L1', x0, y0, x0, y1, run);
    seg('L1', x1, y0, x1, y1, run);
    seg('L1', x0, y1, x1, y1, run);
    seg('L1', x1 + dx, y0 + dy, x1 + dx, y1 + dy, run / 2);
    seg('L1', x0, y1, x0 + dx, y1 + dy, 1);
    seg('L1', x1, y1, x1 + dx, y1 + dy, 1);
    seg('L1', x0 + dx, y1 + dy, x1 + dx, y1 + dy, run / 2);
    if (l.size === 'mini') continue;
    // The far side, seen through the glass.
    seg('L3', x0 + dx, y0 + dy, x0 + dx, y1 + dy, run / 2);
    seg('L3', x0, y0, x0 + dx, y0 + dy);
    seg('L3', x0 + dx, y0 + dy, x1 + dx, y0 + dy);
    const step = PROFIT_PER_FLOOR * (fine ? 1 : 2);
    for (let v = k.a + step; v < k.b; v += step) {
      seg('L2', x0, y(v), x1, y(v), fine && r() < 0.25 ? 4 : 0);
      if (fine) seg('L2', x1, y(v), x1 + dx, y(v) + dy);
      if (fine && strong && r() < 0.5) seg('L3', x0 + dx, y(v) + dy, x1 + dx, y(v) + dy);
    }
    const bays = Math.max(2, Math.round((x1 - x0) / (fine ? 11 : 9)));
    for (let i = 1; i < bays; i++) {
      const x = x0 + ((x1 - x0) * i) / bays;
      seg('L2', x, y0, x, y1, fine && r() < 0.3 ? 4 : 0);
      if (fine && i % 2 === 0) seg('L3', x + dx, y0 + dy, x + dx, y1 + dy);
    }
    if (fine) seg('L2', x1 + dx / 2, y0 + dy / 2, x1 + dx / 2, y1 + dy / 2);
    const n = k.brace ?? 0;
    for (let i = 0; i < n; i++) {
      const [p, q] = [y0 + ((y1 - y0) * i) / n, y0 + ((y1 - y0) * (i + 1)) / n];
      seg('L3', x0, p, x1, q, run / 2);
      seg('L3', x1, p, x0, q, run / 2);
    }
  }
  if (study.mast) {
    const top = study.blocks.at(-1)!;
    const x = ((top.x0 + top.x1) / 2) * P;
    seg('L1', x - 2, y(study.mast[0]), x, y(study.mast[1]));
    seg('L1', x + 2, y(study.mast[0]), x, y(study.mast[1]));
  }
  // Setting-out lines through the main walls, down into the ground and past the roof.
  if (fine)
    for (const k of study.blocks.slice(0, 2))
      for (const x of [k.x0 * P, k.x1 * P]) seg('C', x, 6, x, y(k.b) - range(r, 14, 34));
  const get = (c: string) => [...pen.groups.values()].find((p) => p.cls === c)?.d ?? '';
  return {
    edge: get('L1'),
    grid: get('L2'),
    back: get('L3'),
    setting: get('C'),
    face: face.join(''),
    wash: puddle(study, r, l, P, strong),
  };
}

const LEVELS = SCORING_TIER_IDS.map((id) => TIERS[id].profit);

/** Staff, dimension line and compass: how a height is taken on the plot that is being played. */
function Measure({ l, P, x0 }: { l: SkylineLayout; P: number; x0: number }) {
  const y = (v: number) => -v * l.u;
  const top = y(MAX_PROFIT_PER_ROUND);
  const full = l.size === 'full';
  const rod = -Math.round(P * 0.41);
  const dim = Math.round(P * 0.45);
  const w = full ? 5 : 3;
  const blocks: string[] = [];
  // A levelling staff: one field per floor, black and white in turn, wider at every fifth.
  for (let v = 0; v < MAX_PROFIT_PER_ROUND; v += 2 * PROFIT_PER_FLOOR)
    blocks.push(`M${rod - w} ${y(v)}V${y(v + PROFIT_PER_FLOOR)}h${w}V${y(v)}z`);
  const fives = [250, 500, 750].map((v) => `M${rod - w - 4} ${y(v)}h${w + 7}`).join('');
  const R = -top;
  // The compass stays on the sheet: from the first plot to the axis.
  const swing = (k: number, from: number, to: number) => {
    const reach = (x: number) => Math.acos(clamp(x / (R * k), -1, 1));
    const a0 = Math.max(from, -reach(l.left - 6 - x0));
    const a1 = Math.min(to, -reach(l.axisX - 6 - x0));
    if (a1 <= a0) return '';
    const q = (a: number) => `${(R * k * Math.cos(a)).toFixed(1)} ${(R * k * Math.sin(a)).toFixed(1)}`;
    return `M${q(a0)}A${(R * k).toFixed(1)} ${(R * k).toFixed(1)} 0 0 1 ${q(a1)}`;
  };
  return (
    <>
      {full && (
        <g fill="none" stroke={PENCIL} strokeWidth={0.8} className="q-plan-draw" style={{ animationDelay: '900ms' }}>
          <path pathLength={1} d={swing(1, -2.35, -0.79)} opacity={0.5} />
          <path pathLength={1} d={swing(0.6, -2.7, -0.44)} opacity={0.38} />
        </g>
      )}
      <g stroke={BLUE} fill="none" className="q-plan-in" style={{ animationDelay: '1100ms' }}>
        <path d={blocks.join('')} fill={BLUE} fillOpacity={0.72} stroke="none" />
        <path d={`M${rod - w} 0V${top}h${w}V0z${full ? fives : ''}`} strokeWidth={0.8} opacity={0.8} />
        {full && (
          <>
            <path d={`M${dim} 6V${top - 6}`} strokeWidth={0.8} opacity={0.75} />
            <path
              d={[0, ...LEVELS].map((v) => `M${dim - 3.5} ${y(v) + 3.5}l7 -7M${dim - 9} ${y(v)}h14`).join('')}
              strokeWidth={1}
              opacity={0.85}
            />
          </>
        )}
      </g>
    </>
  );
}

const Plan = memo(function Plan({
  l,
  index,
  seed,
  kind,
}: {
  l: SkylineLayout;
  index: number;
  seed: string;
  kind: 'idle' | 'active';
}) {
  const id = useId().replaceAll(':', '');
  const active = kind === 'active';
  const P = l.size === 'mini' ? Math.min(l.P, l.u * 640) : l.P;
  const d = useMemo(() => {
    if (active) return draw(ENVELOPE, stream(seed, 40 + index), l, P, true);
    // Seven plots, six studies: the order changes with the day and neighbours always differ.
    const order = stream(seed, 60);
    const first = Math.floor(order() * STUDIES.length);
    const stride = pick(order, [1, 5]);
    return draw(
      STUDIES[(first + index * stride) % STUDIES.length]!(stream(seed, 50 + index)),
      stream(seed, 40 + index),
      l,
      P,
      false,
    );
  }, [active, seed, index, l, P]);
  const top = -MAX_PROFIT_PER_ROUND * l.u;
  const ink = active ? '#2459B5' : PENCIL;
  const at = (ms: number) => (active ? { className: 'q-plan-draw', style: { animationDelay: `${ms}ms` } } : {});
  return (
    <>
      <defs>
        {/* The higher, the less certain. */}
        <linearGradient id={`${id}w`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2={top}>
          <stop offset="0" stopColor={active ? '#5BA6DF' : '#7FC0DB'} stopOpacity={active ? 0.5 : 0.3} />
          <stop offset="0.45" stopColor="#8FC3E6" stopOpacity={active ? 0.26 : 0.12} />
          <stop offset="1" stopColor="#C9D9EA" stopOpacity={active ? 0.08 : 0.02} />
        </linearGradient>
        <linearGradient id={`${id}s`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2={top}>
          <stop offset="0" stopColor={ink} stopOpacity={active ? 0.95 : 0.74} />
          <stop offset="1" stopColor={ink} stopOpacity={active ? 0.62 : 0.36} />
        </linearGradient>
      </defs>
      {l.size !== 'mini' && (
        <path
          d={d.wash}
          fill={active ? '#4FB4DE' : '#6FBAD6'}
          fillOpacity={active ? 0.17 : 0.1}
          stroke={active ? '#2F8FCB' : '#5AA6C8'}
          strokeOpacity={active ? 0.34 : 0.2}
          strokeWidth={1.1}
          {...(active ? { className: 'q-plan-in' } : {})}
        />
      )}
      <path d={d.face} fill={`url(#${id}w)`} {...(active ? { className: 'q-plan-in' } : {})} />
      <g fill="none" strokeLinecap="round" stroke={`url(#${id}s)`}>
        <path pathLength={1} d={d.setting} stroke={PENCIL} strokeWidth={0.6} opacity={active ? 0.6 : 0.4} {...at(0)} />
        <path pathLength={1} d={d.back} strokeWidth={0.6} opacity={active ? 0.5 : 0.55} {...at(500)} />
        <path pathLength={1} d={d.grid} strokeWidth={active ? 0.75 : 0.6} opacity={active ? 0.62 : 0.66} {...at(420)} />
        <path pathLength={1} d={d.edge} strokeWidth={active ? 1.15 : 0.8} opacity={active ? 0.95 : 0.9} {...at(120)} />
      </g>
      {active && l.size !== 'mini' && <Measure l={l} P={P} x0={l.cx[index]!} />}
    </>
  );
});

export type PlanState = 'idle' | 'active' | 'leaving' | null;

/**
 * Pencil behind the skyline: a study of another building on every open plot, and on the plot being played the
 * construction drawing of the largest one the sheet allows. Each plot is a drawing of its own, so that a plan can fade
 * without the others being painted again.
 */
export function Plans({ l, seed, states }: { l: SkylineLayout; seed: string; states: readonly PlanState[] }) {
  return (
    <div className="q-plans" aria-hidden="true">
      {states.flatMap((state, index) => {
        if (state === null) return [];
        const sheet = (kind: 'idle' | 'active') => (
          <svg
            // biome-ignore lint/suspicious/noArrayIndexKey: a plot is its number.
            key={`${index}${kind}`}
            aria-hidden="true"
            width={1}
            height={1}
            data-plan={kind}
            data-state={state}
            style={{ left: l.cx[index], top: l.groundY }}
          >
            <Plan l={l} index={index} seed={seed} kind={kind} />
          </svg>
        );
        return [...(state === 'leaving' ? [] : [sheet('idle')]), ...(state === 'idle' ? [] : [sheet('active')])];
      })}
    </div>
  );
}
