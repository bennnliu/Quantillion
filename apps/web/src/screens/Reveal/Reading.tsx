import { SCORING_TIER_IDS, TIERS, type TierId } from '@quantillion/shared';
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { deviceRatio, span } from '../../art';
import { paintStroke } from './paintStroke';
import { beatsOf, climb } from './verdict';

const HEIGHT = 26;

/**
 * The score as one brush stroke along a rule that runs from 0 to 100 bps, with a tick at every tier level.
 * It ends exactly at the score. It repeats the height of the tower, so it is hidden from screen readers.
 */
export function Reading({ tier, seed, playing }: { tier: TierId; seed: string; playing: boolean }) {
  const def = TIERS[tier];
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const length = (width * def.bps) / 100;

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const read = () => setWidth(Math.round(el.clientWidth));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (!canvas.current || length === 0) return;
    paintStroke(canvas.current, { def, seed, length, height: HEIGHT, dpr: deviceRatio() });
  }, [def, seed, length]);

  useEffect(() => {
    const el = canvas.current;
    if (!playing || !el || length === 0) return;
    const { countA, countB } = beatsOf(tier);
    let start = -1;
    let frame = 0;
    const step = (now: number) => {
      if (start < 0) start = now;
      const t = now - start;
      const q = climb(span(t, countA, countB)) * length;
      el.style.maskImage = `linear-gradient(to right, #000 ${q - 18}px, transparent ${q + 4}px)`;
      if (t < countB) frame = requestAnimationFrame(step);
    };
    el.style.maskImage = 'linear-gradient(transparent, transparent)';
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      el.style.maskImage = '';
    };
  }, [playing, tier, length]);

  return (
    <div className="rv-reading" aria-hidden="true">
      <span>0</span>
      <div className="rv-reading__scale" ref={root}>
        {length > 0 ? <canvas ref={canvas} style={{ width: length, height: HEIGHT }} /> : null}
        <i className="rv-reading__rule" />
        {SCORING_TIER_IDS.map((id) => (
          <i
            key={id}
            className="rv-reading__tick"
            data-on={id === tier || undefined}
            style={{ '--at': TIERS[id].bps / 100 } as CSSProperties}
          />
        ))}
      </div>
      <span>100</span>
    </div>
  );
}
