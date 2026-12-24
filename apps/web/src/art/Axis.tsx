import { SCORING_TIER_IDS, TIERS } from '@quantillion/shared';
import { FRAME_BPS, type SkylineLayout, spread } from './layout';
import { T } from './timeline';
import { AMBER_INK, INK, INK3, MONO, PENCIL, RULE } from './tokens';

/** Right-hand price axis that is also the elevation datum. Labels keep apart; leaders tie them to their level. */
export function Axis({
  l,
  average,
  prevAverage,
  part,
}: {
  part: 'levels' | 'average';
  l: SkylineLayout;
  average: number | null;
  prevAverage: number | null;
}) {
  if (l.size === 'mini') return null;
  const full = l.size === 'full';
  const yOf = (b: number) => l.groundY - b * l.u;
  const x = l.axisX;
  const right = l.w - 2;
  const levels = [...SCORING_TIER_IDS].reverse().map((id) => TIERS[id]);
  const items = levels.map((t) => ({ y: yOf(t.bps), gap: full ? 13.5 : 12 }));
  if (average !== null) items.push({ y: yOf(average), gap: 19 });
  // Zero sits on the ground line, so nothing may be pushed below it.
  const ys = spread([...items, { y: l.groundY, gap: 12 }]);
  const lift = Math.max(0, ys[ys.length - 1]! - l.groundY);
  const at = (i: number) => ys[i]! - (ys[i]! > l.groundY - 40 ? lift : 0);
  const tx = x + (full ? 19 : 13);
  const avgY = average === null ? 0 : yOf(average);
  const tagY = average === null ? 0 : at(levels.length);
  const slide = average !== null && prevAverage !== null ? (average - prevAverage) * l.u : 0;
  if (part === 'average') {
    if (average === null) return null;
    return (
      <g fontFamily={MONO} fontSize={11}>
        <g data-k={prevAverage === null ? 'fade' : 'move'} data-a={T.avgA} data-b={T.avgB} data-y={slide}>
          <path d={`M${l.left - 6} ${avgY}H${x}`} stroke={AMBER_INK} strokeWidth={1.3} strokeDasharray="8 4" />
          <path d={`M${x} ${avgY}L${tx - 9} ${tagY}`} stroke={AMBER_INK} strokeWidth={1.1} />
          {full ? (
            <>
              <path d={`M${tx - 9} ${tagY}l6 -8.5H${Math.min(right, tx + 52)}v17H${tx - 3}z`} fill={AMBER_INK} />
              <text x={tx} y={tagY + 3.9} fill="#FFFDF8" fontWeight={600}>
                AVG {Math.round(average)}
              </text>
            </>
          ) : (
            <>
              <path d={`M${tx - 9} ${tagY}l5 -7H${Math.min(right, tx + 24)}v14H${tx - 4}z`} fill={AMBER_INK} />
              <text x={tx - 1} y={tagY + 3.9} fill="#FFFDF8" fontWeight={600}>
                {Math.round(average)}
              </text>
            </>
          )}
        </g>
      </g>
    );
  }
  return (
    <g fontFamily={MONO} fontSize={11}>
      <path d={`M${x} ${l.groundY + 8}V${yOf(100) - 14}`} stroke={RULE} strokeWidth={1} />
      <path
        d={levels.map((t) => `M${l.left - 6} ${yOf(t.bps).toFixed(2)}H${x}`).join('')}
        stroke={PENCIL}
        strokeWidth={0.5}
        strokeDasharray="1.5 4"
        opacity={0.75}
      />
      <path
        d={levels.map((t) => `M${x - 5} ${yOf(t.bps).toFixed(2)}H${x + 4}`).join('')}
        stroke={INK}
        strokeWidth={1.1}
      />
      <path
        d={levels.map((t, i) => `M${x + 4} ${yOf(t.bps).toFixed(2)}L${tx - 5} ${at(i).toFixed(2)}`).join('')}
        stroke={RULE}
        strokeWidth={0.7}
        fill="none"
      />
      {/* Level markers, as on an elevation. */}
      {full && (
        <path
          d={levels.map((t) => `M${x - 5} ${(yOf(t.bps) - 5.4).toFixed(2)}h8l-4 5.4z`).join('')}
          fill="none"
          stroke={INK}
          strokeWidth={0.7}
        />
      )}
      {levels.map((t, i) => (
        <text key={t.id} x={tx} y={at(i) + 3.8}>
          <tspan fill={INK} fontWeight={600}>
            {t.bps}
          </tspan>
          {full && (
            <tspan x={tx + 28} fill={INK3}>
              {t.name}
            </tspan>
          )}
        </text>
      ))}
      {full && (
        <text x={tx} y={yOf(FRAME_BPS) + 2} fill={INK3}>
          SHEET LIMIT
        </text>
      )}
      <text x={tx} y={l.groundY + 3.8} fill={INK3}>
        0{full && <tspan x={tx + 28}>bps</tspan>}
      </text>
    </g>
  );
}
