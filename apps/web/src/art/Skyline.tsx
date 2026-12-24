import { formatMoney, hash8, MAX_PROFIT_PER_ROUND, ROUNDS, TIERS, type TierId } from '@quantillion/shared';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AverageLine, Axis } from './Axis';
import { type TowerGeometry, towerGeometry } from './geometry';
import { type Caption, placeCaptions, placeLabels } from './labels';
import { type Box, lineAround, type SkylineLayout, skylineLayout } from './layout';
import { type PlanState, Plans } from './Plans';
import { deviceRatio, type Placed, paintRising, paintStatic, sizeCanvas, skyWidth, towerArea } from './paintCanvas';
import { Bubble, Dimension, Footprint, Ground, HALO, RoofLabel, TowerInk } from './parts';
import { mulberry32, seedNumber } from './rng';
import { rest, revealMs, T } from './timeline';
import { BLUE, HAND, INK2, MONO, PAPER, PENCIL, RULE } from './tokens';
import type { SkylineProps, SkylineTower } from './types';
import { useBuild } from './useBuild';
import { bloomReady, warmOne, washReady } from './wash';

/** Composed by eye: tall and low alternate and the spire stands off-centre. */
const SPECIMENS: ReadonlyArray<readonly TierId[]> = [
  ['consensus', 'edge', 'offindex', 'darkpool', 'crowded', 'fattail', 'consensus'],
  ['offindex', 'crowded', 'darkpool', 'consensus', 'fattail', 'edge', 'crowded'],
  ['edge', 'consensus', 'fattail', 'crowded', 'offindex', 'darkpool', 'consensus'],
  ['crowded', 'darkpool', 'consensus', 'edge', 'fattail', 'offindex', 'consensus'],
];
export function specimenTowers(dayId: string): SkylineTower[] {
  const seed = hash8(`specimen|${dayId}`);
  const r = mulberry32(seedNumber(seed));
  const set = SPECIMENS[Math.floor(r() * SPECIMENS.length)]!;
  return set.map((tier, index) => ({ index, state: 'built', tier, seed: hash8(`${seed}|${index}`) }));
}

/**
 * Size of the drawing. A turn of the phone is read at once, a drag of the window again once it settles; a change of
 * screen (`when`) before the next paint.
 * A hidden drawing has no size: it draws nothing and plays nothing.
 */
function useBox(ref: React.RefObject<HTMLElement | null>, when: string) {
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new `when` changes the box from outside.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const w = Math.round(el.clientWidth);
      const h = Math.round(el.clientHeight);
      if (w > 0 && h > 0) setBox((b) => (b && b.w === w && b.h === h ? b : { w, h }));
      else setBox(null);
    };
    read();
    // Repaint once a drag settles: washes are costly, a stretched frame is not.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ro = new ResizeObserver(() => {
      if (timer === undefined) read();
      clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        read();
      }, 90);
    });
    ro.observe(el);
    return () => {
      clearTimeout(timer);
      ro.disconnect();
    };
  }, [ref, when]);
  return box;
}

function describe(towers: readonly SkylineTower[], average: number | null): string {
  const parts = towers.map((t) => {
    const n = `Prompt ${t.index + 1}: `;
    if (t.state === 'built' && t.tier) {
      const d = TIERS[t.tier];
      return `${n}${formatMoney(d.profit)}, ${d.name}${t.caption ? `, ${t.caption}` : ''}`;
    }
    return n + (t.state === 'active' ? 'in progress' : 'not built yet');
  });
  return `Skyline of ${towers.length} plots. ${parts.join('. ')}.${average === null ? '' : ` Your average ${formatMoney(average)}.`}`;
}

/** The Fat Tail sky may run this far above the box; it fades out before the edge. */
const BLEED = 90;

const isBuilt = (t: SkylineTower) => t.state === 'built' && t.tier !== undefined;

export function Skyline(p: SkylineProps) {
  // The specimen fades away under the empty plots when the run starts.
  const [ghost, setGhost] = useState<string | null>(null);
  const day = p.specimen?.dayId ?? null;
  const lastDay = useRef(day);
  const root = useRef<HTMLDivElement>(null);
  /** Size of the specimen while it stood. */
  const stood = useRef<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    if (day !== null && root.current) stood.current = { w: root.current.clientWidth, h: root.current.clientHeight };
  });
  useEffect(() => {
    const was = lastDay.current;
    lastDay.current = day;
    if (was === null || day !== null || p.reducedMotion) return;
    setGhost(was);
    const id = setTimeout(() => setGhost(null), 320);
    return () => {
      clearTimeout(id);
      setGhost(null);
    };
  }, [day, p.reducedMotion]);

  return (
    <div
      ref={root}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        maxWidth: 1580,
        marginInline: 'auto',
        overflow: 'visible',
      }}
    >
      {day !== null ? (
        <Drawing {...p} key="specimen" towers={specimenTowers(day)} revealIndex={null} average={null} />
      ) : (
        <Drawing {...p} key="run" />
      )}
      {ghost !== null && day === null && (
        <div
          ref={fadeOut}
          // It fades at the size it had: a skyline never changes its scale.
          style={{
            position: 'absolute',
            bottom: 0,
            left: '50%',
            translate: '-50%',
            width: stood.current?.w ?? '100%',
            height: stood.current?.h ?? '100%',
            pointerEvents: 'none',
          }}
          aria-hidden
        >
          <Drawing
            {...p}
            specimen={{ dayId: ghost }}
            towers={specimenTowers(ghost)}
            revealIndex={null}
            average={null}
            reducedMotion
            bare
          />
        </div>
      )}
    </div>
  );
}
const fadeOut = (el: HTMLDivElement | null) => {
  el?.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'ease-out', fill: 'forwards' });
};

function Drawing(p: SkylineProps & { bare?: boolean }) {
  const { towers, size, average } = p;
  const root = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  /** The finished towers: one bitmap that is not touched while another tower goes up. */
  const canvas = useRef<HTMLCanvasElement>(null);
  /** The tower that goes up. */
  const live = useRef<HTMLCanvasElement>(null);
  const box = useBox(root, `${size}|${p.revealIndex !== null}`);
  const l = useMemo(() => (box ? skylineLayout(size, box.w, box.h) : null), [box, size]);

  // When a screen gives the sheet more or less height, the finished towers stretch to the new scale from the ground.
  const lastScale = useRef<SkylineLayout | null>(null);
  useLayoutEffect(() => {
    const was = lastScale.current;
    lastScale.current = l;
    if (!l || !was || was.size !== l.size || was.w !== l.w || was.u === l.u || p.reducedMotion) return;
    root.current?.animate?.([{ transform: `scaleY(${was.u / l.u})` }, { transform: 'none' }], {
      duration: 320,
      easing: 'cubic-bezier(.2,.8,.2,1)',
    });
  }, [l, p.reducedMotion]);

  // Geometry depends only on what is built, not on the identity of the props.
  const sig = towers.map((t) => (isBuilt(t) ? `${t.tier}:${t.seed ?? '0'}` : '-')).join('|');
  const geos = useMemo<Array<TowerGeometry | null>>(() => {
    if (!l) return [];
    return sig.split('|').map((s) => {
      if (s === '-') return null;
      const [tier, seed] = s.split(':') as [TierId, string];
      return towerGeometry({
        tier,
        seed,
        u: l.u,
        pitch: l.size === 'mini' ? Math.min(l.P, l.u * 640) : l.P,
        lod: l.lod,
      });
    });
  }, [sig, l]);

  const specimen = p.specimen ?? null;
  const ri = p.revealIndex;
  const revealing = !specimen && ri !== null && geos[ri] ? ri : null;
  const sweeping = !specimen && revealing === null && p.drawAverage === true && average !== null && size !== 'mini';
  const key = specimen
    ? p.bare
      ? null
      : `specimen|${specimen.dayId}`
    : revealing !== null
      ? `${revealing}|${towers[revealing]!.tier}|${towers[revealing]!.seed}`
      : sweeping
        ? 'average'
        : null;
  const duration = specimen
    ? T.specimenEnd
    : revealing !== null
      ? revealMs(towers[revealing]!.tier!)
      : sweeping
        ? T.avgDraw
        : 0;
  const plan = (i: number) => {
    const tier = towers[i]?.tier ?? 'none';
    if (!specimen) return { delay: 0, rate: 1 };
    const delay = i * 115;
    return { delay, rate: revealMs(tier) / (T.specimenEnd - delay) };
  };

  const placed = useMemo<Array<Placed | null>>(
    () => (l ? geos.map((g, i) => (g ? { g, x: l.cx[i]!, y: l.groundY } : null)) : []),
    [geos, l],
  );
  const job = useRef(0);
  useEffect(() => () => cancelAnimationFrame(job.current), []);
  const still = useRef<{ sig: string; whole: boolean } | null>(null);
  const rising = revealing === null ? null : placed[revealing]!;
  const area = l && rising ? towerArea(rising, l, BLEED) : null;

  // The sky of a Fat Tail on the first or last plot runs on into the margin.
  const side = useMemo(
    () =>
      l
        ? Math.ceil(
            Math.max(0, ...placed.map((q) => (q ? Math.max(skyWidth(q.g) - q.x, q.x + skyWidth(q.g) - l.w) : 0))),
          )
        : 0,
    [placed, l],
  );

  const swept = useRef<unknown>(null);
  const paint = (t: number | null) => {
    const c = canvas.current;
    if (!c || !l) return;
    // Only the average line moves: the paint stays as it is.
    if (sweeping && t !== null) {
      if (swept.current === placed) return;
      swept.current = placed;
      t = null;
    }
    const dpr = deviceRatio();
    const all = placed.filter((q): q is Placed => q !== null);
    cancelAnimationFrame(job.current);
    const gs = all.map((q) => q.g);
    if (t === null) {
      const ctx = sizeCanvas(c, l.w, l.h, dpr, BLEED, side);
      if (!ctx) return;
      still.current = null;
      c.style.opacity = '';
      if (live.current) live.current.width = 0;
      // Ink is on screen first; missing washes follow one per frame, so nothing blocks.
      const step = () => {
        const more = warmOne(gs, dpr);
        const cx = sizeCanvas(c, l.w, l.h, dpr, BLEED, side);
        if (cx) paintStatic(cx, all, dpr, true);
        if (more) job.current = requestAnimationFrame(step);
      };
      if (gs.every((g) => washReady(g, dpr) && bloomReady(g, dpr))) paintStatic(ctx, all, dpr);
      else {
        paintStatic(ctx, all, dpr, true);
        job.current = requestAnimationFrame(step);
      }
      return;
    }
    // Mix the paints during the pencil phase, one tower a frame.
    const first = revealing === null ? null : geos[revealing];
    if (t > 0) warmOne(first ? [first, ...gs] : gs, dpr);
    if (specimen) {
      const ctx = sizeCanvas(c, l.w, l.h, dpr, BLEED, side);
      if (!ctx) return;
      placed.forEach((q, i) => {
        if (!q) return;
        const { delay, rate } = plan(i);
        paintRising(ctx, q, dpr, (t - delay) * rate);
      });
      return;
    }
    const id = `${sig}|${l.w}x${l.h}|${revealing}|${dpr}`;
    if (still.current?.sig !== id || !still.current.whole) {
      const ctx = sizeCanvas(c, l.w, l.h, dpr, BLEED, side);
      const done = placed.filter((q, i): q is Placed => q !== null && i !== revealing);
      // At a scale not seen before, their paint is mixed one bitmap a frame, never all at once.
      const whole = done.every((q) => washReady(q.g, dpr) && bloomReady(q.g, dpr));
      if (ctx) paintStatic(ctx, done, dpr, !whole);
      still.current = { sig: id, whole };
    }
    c.style.opacity = String(rest(t, duration));
    // Before the paint rises there is only ink.
    if (!live.current || !area || !rising || t < T.washA) return;
    const ctx = sizeCanvas(live.current, area.w, area.h, dpr);
    if (!ctx) return;
    ctx.translate(-area.x, -area.y);
    paintRising(ctx, rising, dpr, t);
  };

  useBuild({
    key,
    ready: l !== null,
    layout: geos,
    duration,
    skipToken: p.skipToken,
    reducedMotion: p.reducedMotion,
    root: svg,
    paint,
    onDone: () => {
      if (revealing !== null) p.onRevealDone?.(revealing);
    },
  });

  const others = towers.filter((t) => isBuilt(t) && t.index !== revealing);
  const { places, boxes } = useMemo(() => (l ? placeLabels(l, geos) : { places: [], boxes: [] }), [l, geos]);
  const answers = towers.map((t) => (isBuilt(t) ? (t.caption ?? '') : '')).join('\n');
  const captions = useMemo(() => (l && !specimen ? placeCaptions(l, answers.split('\n')) : []), [l, answers, specimen]);
  // On the smallest specimen the stamp needs the room of the figures. The axis has them all.
  const crowded = specimen !== null && l !== null && l.P < 34;
  const planned = specimen || p.bare ? null : (p.plans ?? null);
  const planStates = towers.map(
    (t, i): PlanState =>
      i === revealing
        ? p.reducedMotion
          ? null
          : 'leaving'
        : geos[i]
          ? null
          : t.state === 'active'
            ? 'active'
            : 'idle',
  );
  const clip = `${useId().replaceAll(':', '')}avg`;
  const prevAverage = others.length ? others.reduce((n, t) => n + TIERS[t.tier!].profit, 0) / others.length : null;

  return (
    <div
      ref={root}
      className="q-art"
      style={{ position: 'absolute', inset: 0, transformOrigin: `50% ${l?.groundY ?? 0}px` }}
    >
      {l && planned && <Plans l={l} seed={planned} states={planStates} />}
      <canvas
        ref={canvas}
        aria-hidden
        style={{
          position: 'absolute',
          left: -side,
          top: -BLEED,
          width: (l?.w ?? 0) + 2 * side,
          height: (l?.h ?? 0) + BLEED,
          pointerEvents: 'none',
        }}
      />
      {area && (
        <canvas
          ref={live}
          aria-hidden
          style={{
            position: 'absolute',
            left: area.x,
            top: area.y,
            width: area.w,
            height: area.h,
            pointerEvents: 'none',
          }}
        />
      )}
      {l && (
        <svg
          ref={svg}
          width={l.w}
          height={l.h}
          viewBox={`0 0 ${l.w} ${l.h}`}
          role="img"
          aria-label={specimen ? 'Specimen skyline: an example, not your score.' : describe(towers, average)}
          style={{ position: 'absolute', inset: 0, overflow: 'visible', display: 'block' }}
        >
          {!p.bare && (
            <Sheet
              l={l}
              geos={geos}
              towers={towers}
              average={average}
              prevAverage={revealing === null ? average : prevAverage}
              building={revealing !== null}
              boxes={boxes}
              captions={captions}
            />
          )}
          {geos.map((g, i) => {
            if (!g) return null;
            const pl = plan(i);
            const t = towers[i]!;
            const building = specimen !== null || i === revealing;
            const aside = !building && revealing !== null && !p.reducedMotion;
            return (
              <g
                key={t.index}
                {...(building || aside ? { 'data-build': '', 'data-delay': pl.delay, 'data-rate': pl.rate } : {})}
              >
                <g
                  transform={`translate(${l.cx[i]} ${l.groundY})`}
                  {...(aside ? { 'data-k': 'rest', 'data-a': duration } : {})}
                >
                  <TowerInk g={g} />
                </g>
              </g>
            );
          })}
          {average !== null && size !== 'mini' && (
            <g {...(revealing !== null || sweeping ? { 'data-build': '' } : {})}>
              {sweeping && (
                <clipPath id={clip}>
                  <rect
                    x={l.left - 8}
                    y={0}
                    width={l.axisX - l.left + 10}
                    height={l.h}
                    data-k="wipe"
                    data-a={0}
                    data-b={T.avgDraw}
                    data-v={l.axisX - l.left + 10}
                  />
                </clipPath>
              )}
              {revealing !== null && prevAverage !== null && (
                <g data-k="cross" data-a={-2} data-b={-1} data-c={T.avgA} data-d={T.avgB} visibility="hidden">
                  <AverageLine l={l} average={prevAverage} avoid={boxes} />
                </g>
              )}
              <g {...(revealing !== null ? { 'data-k': 'fade', 'data-a': T.avgA, 'data-b': T.avgB } : {})}>
                <AverageLine l={l} average={average} avoid={boxes} clip={sweeping ? clip : undefined} />
              </g>
            </g>
          )}
          {/* Lettering last, so no line runs through a number. */}
          {size !== 'mini' &&
            geos.map((g, i) => {
              if (!g) return null;
              const pl = plan(i);
              return (
                <g
                  key={towers[i]!.index}
                  {...(specimen || i === revealing
                    ? { 'data-build': '', 'data-delay': pl.delay, 'data-rate': pl.rate }
                    : {})}
                >
                  {i === revealing && <Crosshair l={l} x={l.cx[i]!} g={g} />}
                  <g transform={`translate(${l.cx[i]} ${l.groundY})`}>
                    {size === 'full' && <Dimension g={g} />}
                    {places[i] && !crowded && <RoofLabel g={g} size={size} at={places[i]} />}
                  </g>
                </g>
              );
            })}
          {specimen && !p.bare && <Stamp l={l} geos={geos} />}
        </svg>
      )}
    </div>
  );
}

/** Everything that is on the sheet before a tower goes up. */
function Sheet({
  l,
  geos,
  towers,
  average,
  prevAverage,
  building,
  boxes,
  captions,
}: {
  l: SkylineLayout;
  geos: Array<TowerGeometry | null>;
  towers: SkylineTower[];
  average: number | null;
  prevAverage: number | null;
  building: boolean;
  /** Lettering above the roofs: no line runs through it. */
  boxes: readonly Box[];
  captions: ReadonlyArray<Caption | null>;
}) {
  const full = l.size === 'full';
  const mini = l.size === 'mini';
  const y100 = l.groundY - MAX_PROFIT_PER_ROUND * l.u;
  const right = mini ? l.w - 10 : l.axisX;
  const br = full ? 11.5 : 9;
  const by = l.groundY + (full ? 26 : 18);
  const built = towers
    .filter(isBuilt)
    .map((t) => (l.cx[t.index]! - l.P * 0.2).toFixed(0))
    .join(',');
  return (
    <>
      <g {...(building ? { 'data-build': '' } : {})}>
        <Axis l={l} average={average} prevAverage={prevAverage} avoid={boxes} />
      </g>
      {/* Plot centre-lines: the wick of each candle runs up to the sheet high. */}
      {!mini && (
        <g fill="none" strokeLinecap="round">
          {towers.map((t) => {
            const g = geos[t.index];
            const x = l.cx[t.index]!;
            const top = y100 - 9;
            const from = g
              ? l.groundY + (g.tier === 'none' ? (full ? -68 : -34) : g.topY - (full ? 34 : 20))
              : l.groundY - (t.state === 'active' ? 44 : 0);
            const on = t.state === 'active';
            return (
              <g key={t.index} stroke={on ? BLUE : PENCIL} strokeWidth={on ? 1.2 : 0.8} opacity={on ? 0.95 : 0.85}>
                {from > top + 6 && <path d={plumb(x, from, top, boxes)} strokeDasharray="12 3 2 3" />}
                {g?.tier !== 'fattail' && <path d={`M${x - 3.5} ${y100}h7`} strokeWidth={0.7} opacity={0.7} />}
                <path d={`M${x} ${l.groundY + 3}V${by - br - 1}`} />
              </g>
            );
          })}
        </g>
      )}
      {towers.map((t) =>
        geos[t.index] ? null : (
          <g key={t.index} transform={`translate(${l.cx[t.index]} ${l.groundY})`}>
            <Footprint P={l.P} active={t.state === 'active'} lod={l.lod} />
          </g>
        ),
      )}
      <Ground x0={mini ? 8 : l.left - 14} x1={right} y={l.groundY} lod={l.lod} spots={mini ? '' : built} />
      {!mini &&
        towers.map((t) => (
          <Bubble
            key={t.index}
            x={l.cx[t.index]!}
            y={by}
            r={br}
            n={t.index + 1}
            mode={t.state === 'active' ? 'active' : isBuilt(t) ? 'built' : 'empty'}
          />
        ))}
      {captions.map((c, i) =>
        c ? (
          <g key={towers[i]!.index}>
            {c.y > 60 && (
              <path
                d={`M${l.cx[i]} ${by + br + 3}V${l.groundY + c.y - 13}`}
                stroke={RULE}
                strokeWidth={0.8}
                fill="none"
              />
            )}
            <text textAnchor="middle" fontFamily={MONO} fontSize={l.type} fill={INK2}>
              {c.lines.map((line, k) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: "Bora Bora" has two equal lines.
                <tspan key={k} x={l.cx[i]} y={l.groundY + c.y + k * 14}>
                  {line}
                </tspan>
              ))}
            </text>
          </g>
        ) : null,
      )}
    </>
  );
}

/** A vertical line that breaks around the lettering in its way. */
function plumb(x: number, from: number, to: number, boxes: readonly Box[]) {
  const turned = boxes.map((b) => ({ x0: -b.y1, x1: -b.y0, y0: b.x0, y1: b.x1 }));
  return lineAround(-from, -to, x, turned, 3)
    .map(([a, b]) => `M${x} ${(-a).toFixed(1)}V${(-b).toFixed(1)}`)
    .join('');
}

function Crosshair({ l, x, g }: { l: SkylineLayout; x: number; g: TowerGeometry }) {
  if (g.tier === 'none') return null;
  const ft = g.tier === 'fattail';
  const y = l.groundY + g.roofY;
  const full = l.size === 'full';
  const tm = ft ? [T.ftCrossA, T.ftCrossB, T.ftCrossC, T.ftCrossD] : [T.crossA, T.crossB, T.crossC, T.crossD];
  const tx = l.axisX + (l.size === 'full' ? 19 : 13);
  const w = full ? 57 : l.w - tx;
  return (
    <g data-k="cross" data-a={tm[0]} data-b={tm[1]} data-c={tm[2]} data-d={tm[3]} visibility="hidden">
      <path
        d={`M${l.left - 10} ${y}H${l.axisX}M${x} ${l.groundY + 8}V${y}`}
        stroke={BLUE}
        strokeWidth={1.1}
        strokeDasharray="5 3"
        fill="none"
      />
      <circle cx={x} cy={y} r={4.5} fill="none" stroke={BLUE} strokeWidth={1.5} />
      <path d={`M${l.axisX} ${y}l${tx - l.axisX - 4} -9h${w}v18h-${w}z`} fill={BLUE} />
      <text x={tx} y={y + 4} fontFamily={MONO} fontSize={13} fontWeight={600} fill="#FFFDF8">
        {formatMoney(TIERS[g.tier].profit)}
      </text>
    </g>
  );
}

function Stamp({ l, geos }: { l: SkylineLayout; geos: Array<TowerGeometry | null> }) {
  // Where the sky is emptiest: over the lowest pair of neighbours.
  const top = (i: number) => -(geos[i]?.topY ?? 0);
  let best = 0;
  let low = Number.POSITIVE_INFINITY;
  for (let i = 0; i < geos.length - 1; i++) {
    const h = Math.max(top(i), top(i + 1));
    const near =
      Math.max(top(i - 1), top(i + 2)) * 0.1 +
      (geos[i - 1]?.tier === 'fattail' || geos[i + 2]?.tier === 'fattail' ? 400 * l.u : 0);
    if (h + near < low) {
      low = h + near;
      best = i;
    }
  }
  const mini = l.size === 'mini';
  const full = l.size === 'full';
  // Out of the coloured sky of a Fat Tail next door.
  const shy = geos[best - 1]?.tier === 'fattail' ? 0.36 : geos[best + 2]?.tier === 'fattail' ? -0.36 : 0;
  const s = full ? Math.min(1, l.P / 140) : 0.5;
  // And clear of the figures on the axis.
  const x = Math.min((l.cx[best]! + l.cx[best + 1]!) / 2 + shy * l.P, l.axisX - 108 * s);
  const red = '#B8401F';
  if (mini) {
    const y = l.groundY - Math.min(l.groundY - 9, Math.max(top(best), top(best + 1)) + 14);
    return (
      <g transform={`translate(${x} ${y}) rotate(-3)`} opacity={0.9}>
        <rect x={-41} y={-9} width={82} height={18} fill={PAPER} fillOpacity={0.92} stroke={red} strokeWidth={1.1} />
        <text
          x={0.5}
          y={4.5}
          textAnchor="middle"
          fontFamily={MONO}
          fontSize={13}
          fontWeight={600}
          letterSpacing="1"
          fill={red}
        >
          SPECIMEN
        </text>
      </g>
    );
  }
  const y = l.groundY - (full ? 880 : 840) * l.u;
  return (
    <g transform={`translate(${x} ${y}) rotate(-5) scale(${s})`}>
      <g>
        {/* On a scrap of clean paper: the sky of a Fat Tail may be right behind it. */}
        <rect x={-92} y={-21} width={184} height={40} fill={PAPER} fillOpacity={0.9} stroke={red} strokeWidth={2.2} />
        <rect x={-88} y={-17} width={176} height={32} fill="none" stroke={red} strokeWidth={0.8} />
        <text y={7} textAnchor="middle" fontFamily={MONO} fontSize={23} fontWeight={600} letterSpacing="5" fill={red}>
          SPECIMEN
        </text>
      </g>
      <rect
        x={(full ? -56 : -48) / s}
        y={full ? 26 : 32}
        width={(full ? 112 : 96) / s}
        height={18 / s}
        fill={PAPER}
        fillOpacity={0.86}
      />
      <text
        x={0}
        y={full ? 41 : 60}
        textAnchor="middle"
        fontFamily={HAND}
        fontSize={(full ? 15 : 13) / s}
        fill="#3F6A95"
        {...HALO}
      >
        not your score
      </text>
    </g>
  );
}

export const PLOT_COUNT = ROUNDS;
