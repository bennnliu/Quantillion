import { formatMoney, MAX_PROFIT_PER_ROUND, SCORING_TIER_IDS, TIERS, type TierId } from '@quantillion/shared';
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { deviceRatio, span } from '../../art';
import { paintStroke } from './paintStroke';
import { beatsOf, climb } from './verdict';

const HEIGHT = 26;

/**
 * The score as one brush stroke along a rule that runs from $0 to $1,000, with a tick at every tier level.
 * It ends exactly at the score. It repeats the height of the tower, so it is hidden from screen readers.
 */
export function Reading({ tier, seed, playing }: { tier: TierId; seed: string; playing: boolean }) {
  const def = TIERS[tier];
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const length = (width * def.profit) / MAX_PROFIT_PER_ROUND;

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

  // The tip runs along the finished stroke, and is painted. A CSS mask would make the browser compose the whole
  // window again for every frame.
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!playing || !el || !ctx || length === 0) return;
    const whole = document.createElement('canvas');
    whole.width = el.width;
    whole.height = el.height;
    whole.getContext('2d')?.drawImage(el, 0, 0);
    const show = (share: number) => {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'copy';
      if (share >= 1) ctx.drawImage(whole, 0, 0);
      else {
        const px = el.width / length;
        const x = share * el.width;
        const tip = ctx.createLinearGradient(x - 18 * px, 0, x + 4 * px, 0);
        tip.addColorStop(0, '#000');
        tip.addColorStop(1, 'transparent');
        ctx.fillStyle = tip;
        ctx.fillRect(0, 0, el.width, el.height);
        ctx.globalCompositeOperation = 'source-in';
        ctx.drawImage(whole, 0, 0);
      }
      ctx.restore();
    };
    const { countA, countB } = beatsOf(tier);
    let start = -1;
    let frame = 0;
    const step = (now: number) => {
      if (start < 0) start = now;
      const t = now - start;
      // Nothing to paint before the figure starts to climb.
      if (t >= countA) show(t < countB ? climb(span(t, countA, countB)) : 1);
      if (t < countB) frame = requestAnimationFrame(step);
    };
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, el.width, el.height);
    ctx.restore();
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      show(1);
    };
  }, [playing, tier, length]);

  return (
    <div className="rv-reading" aria-hidden="true">
      <span>{formatMoney(0)}</span>
      <div className="rv-reading__scale" ref={root}>
        {length > 0 ? <canvas ref={canvas} style={{ width: length, height: HEIGHT }} /> : null}
        <i className="rv-reading__rule" />
        {SCORING_TIER_IDS.map((id) => (
          <i
            key={id}
            className="rv-reading__tick"
            data-on={id === tier || undefined}
            style={{ '--at': TIERS[id].profit / MAX_PROFIT_PER_ROUND } as CSSProperties}
          />
        ))}
      </div>
      <span>{formatMoney(MAX_PROFIT_PER_ROUND)}</span>
    </div>
  );
}
