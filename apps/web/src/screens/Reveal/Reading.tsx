import { SCORING_TIER_IDS, TIERS, type TierId } from '@quantillion/shared';
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { deviceRatio } from '../../art/paintCanvas';
import { ease, span } from '../../art/timeline';
import { paintStroke } from './paintStroke';
import { beatsOf, climb } from './verdict';

const HEIGHT = 52;

/**
 * The score as one brush stroke along a rule: the width of the sheet is 100 bps, with a tick at every tier level.
 * It repeats the height of the tower, so it is hidden from screen readers.
 */
export function Reading({ tier, seed, playing }: { tier: TierId; seed: string; playing: boolean }) {
  const def = TIERS[tier];
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState<{ w: number; spill: number } | null>(null);
  const length = box ? (box.w * def.bps) / 100 : 0;
  // Only the Fat Tail runs past the end of the rule.
  const spill = box ? (tier === 'fattail' ? box.spill : 12) : 0;

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const read = () => {
      const { left, width } = el.getBoundingClientRect();
      const w = Math.round(width);
      const next = Math.round(Math.min(72, Math.max(0, document.documentElement.clientWidth - left - width)));
      if (w > 0) setBox((b) => (b?.w === w && b.spill === next ? b : { w, spill: next }));
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (!canvas.current || length === 0) return;
    paintStroke(canvas.current, { def, seed, length, spill, height: HEIGHT, dpr: deviceRatio() });
  }, [def, seed, length, spill]);

  useEffect(() => {
    const el = canvas.current;
    if (!playing || !el || length === 0) return;
    const { countA, countB } = beatsOf(tier);
    const last = tier === 'fattail' ? 2000 : countB;
    let start = -1;
    let frame = 0;
    const step = (now: number) => {
      if (start < 0) start = now;
      const t = now - start;
      // With the figure up to 100, then out past the end with the spire.
      const q = climb(span(t, countA, countB)) * length + ease(span(t, countB - 50, last)) * spill;
      el.style.maskImage = `linear-gradient(to right, #000 ${q - 18}px, transparent ${q + 4}px)`;
      if (t < last) frame = requestAnimationFrame(step);
    };
    el.style.maskImage = 'linear-gradient(transparent, transparent)';
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      el.style.maskImage = '';
    };
  }, [playing, tier, length, spill]);

  return (
    <div className="rv-reading" ref={root} aria-hidden="true">
      {length > 0 ? <canvas ref={canvas} style={{ width: length + spill, height: HEIGHT }} /> : null}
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
  );
}
