import { formatMoney, MAX_PROFIT_PER_ROUND, SCORING_TIER_IDS, TIERS } from '@quantillion/shared';
import { type Box, lineAround, NAMES_FROM, type SkylineLayout, spreadAbove } from './layout';
import { HALO } from './parts';
import { T } from './timeline';
import { AMBER_INK, INK, INK3, MONO, PENCIL, RULE } from './tokens';

const LEVELS = [...SCORING_TIER_IDS].reverse().map((id) => TIERS[id]);
/** Six characters of the axis lettering: the figures end on one line, like a column of prices. */
const FIGURES = formatMoney(MAX_PROFIT_PER_ROUND).length * 13 * 0.6;
const n2 = (v: number) => v.toFixed(2);

/** Label heights beside the axis: one per level, then the average tag. They never touch and never pass zero. */
export function axisLabels(l: SkylineLayout, average: number | null): number[] {
  const yOf = (b: number) => l.groundY - b * l.u;
  const items = LEVELS.map((t) => ({ y: yOf(t.profit), gap: l.size === 'full' ? 14.5 : l.type === 13 ? 13.5 : 12.5 }));
  if (average !== null) items.push({ y: yOf(average), gap: l.size === 'full' ? 20 : 17 });
  return spreadAbove(items, { y: l.groundY, gap: 12 });
}

/** Right-hand price axis that is also the elevation datum. Leaders tie moved labels to their level. */
export function Axis({
  l,
  average,
  prevAverage,
}: {
  l: SkylineLayout;
  average: number | null;
  /** The average shown before the build that is running; labels move over from there. */
  prevAverage: number | null;
}) {
  if (l.size === 'mini') return null;
  const full = l.size === 'full';
  const names = full && l.w >= NAMES_FROM;
  const yOf = (b: number) => l.groundY - b * l.u;
  const x = l.axisX;
  const tx = x + (full ? 19 : 13);
  const column = names ? ({ x: tx + FIGURES, textAnchor: 'end' } as const) : { x: tx };
  const now = axisLabels(l, average);
  const was = axisLabels(l, prevAverage);
  const leaders = (ys: number[]) =>
    LEVELS.map((t, i) => `M${x + 4} ${n2(yOf(t.profit))}L${tx - 5} ${n2(ys[i]!)}`).join('');
  const moved = LEVELS.some((_, i) => Math.abs(now[i]! - was[i]!) > 0.5);
  return (
    <g fontFamily={MONO} fontSize={l.type}>
      <path d={`M${x} ${l.groundY + 8}V${yOf(MAX_PROFIT_PER_ROUND) - 14}`} stroke={RULE} strokeWidth={1} />
      <path
        d={LEVELS.map((t) => `M${l.left - 6} ${n2(yOf(t.profit))}H${x}`).join('')}
        stroke={PENCIL}
        strokeWidth={0.5}
        strokeDasharray="1.5 4"
        opacity={0.75}
      />
      <path d={LEVELS.map((t) => `M${x - 5} ${n2(yOf(t.profit))}H${x + 4}`).join('')} stroke={INK} strokeWidth={1.1} />
      <g stroke={RULE} strokeWidth={0.7} fill="none">
        {moved && (
          <path
            d={leaders(was)}
            data-k="cross"
            data-a={-2}
            data-b={-1}
            data-c={T.avgA}
            data-d={T.avgB}
            visibility="hidden"
          />
        )}
        <path d={leaders(now)} {...(moved ? { 'data-k': 'fade', 'data-a': T.avgA, 'data-b': T.avgB } : {})} />
      </g>
      {LEVELS.map((t, i) => (
        <text
          key={t.id}
          y={now[i]! + 3.8}
          {...HALO}
          strokeOpacity={0.7}
          {...(moved ? { 'data-k': 'move', 'data-a': T.avgA, 'data-b': T.avgB, 'data-y': n2(was[i]! - now[i]!) } : {})}
        >
          <tspan {...column} fill={INK} fontWeight={600}>
            {formatMoney(t.profit)}
          </tspan>
          {names && (
            <tspan x={tx + FIGURES + 9} textAnchor="start" fill={INK3}>
              {t.name}
            </tspan>
          )}
        </text>
      ))}
      <text {...column} y={l.groundY + 3.8} fill={INK3}>
        {formatMoney(0)}
      </text>
    </g>
  );
}

/** The player's own average so far: a dashed last-value line with its tag. It breaks around the lettering on the sheet. */
export function AverageLine({
  l,
  average,
  avoid,
  clip,
}: {
  l: SkylineLayout;
  average: number;
  avoid: readonly Box[];
  /** Id of the clip that uncovers the line, when it is drawn across. */
  clip?: string | undefined;
}) {
  const full = l.size === 'full';
  const x = l.axisX;
  const tx = x + (full ? 19 : 13);
  const y = l.groundY - average * l.u;
  const ys = axisLabels(l, average);
  const tagY = ys[ys.length - 1]!;
  const right = l.w - 1;
  // Whose average it is has to be said: a bare number reads as other players' result.
  const figure = formatMoney(average);
  const start = full ? tx : tx - 1;
  const words =
    [`YOUR AVG ${figure}`, `AVG ${figure}`]
      .slice(full ? 0 : 1)
      .find((s) => start + s.length * l.type * 0.6 + 2 <= l.w) ?? figure;
  const wide = words.length * l.type * 0.6;
  const d = lineAround(l.left - 6, x, y, avoid)
    .map(([a, b]) => `M${n2(a)} ${n2(y)}H${n2(b)}`)
    .join('');
  return (
    <g fontFamily={MONO} fontSize={l.type} fontWeight={600} fill="#FFFDF8">
      <path
        d={d}
        stroke={AMBER_INK}
        strokeWidth={1.3}
        strokeDasharray="8 4"
        fill="none"
        clipPath={clip ? `url(#${clip})` : undefined}
      />
      <g {...(clip ? { 'data-k': 'fade', 'data-a': T.avgDraw * 0.62, 'data-b': T.avgDraw } : {})}>
        <path d={`M${x} ${n2(y)}L${tx - 9} ${n2(tagY)}`} stroke={AMBER_INK} strokeWidth={1.1} />
        <path
          d={
            full
              ? `M${tx - 9} ${n2(tagY)}l6 -8.5H${Math.min(right, tx + wide + 6)}v17H${tx - 3}z`
              : `M${tx - 9} ${n2(tagY)}l5 -7H${Math.min(right, tx + wide + 3)}v14H${tx - 4}z`
          }
          fill={AMBER_INK}
        />
        <text x={start} y={tagY + 4.3}>
          {words}
        </text>
      </g>
    </g>
  );
}
