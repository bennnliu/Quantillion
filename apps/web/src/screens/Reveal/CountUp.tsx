import { TIERS, type TierId } from '@quantillion/shared';
import { useLayoutEffect, useRef } from 'react';
import { span } from '../../art/timeline';
import { beatsOf, climb } from './verdict';

/** The score, climbing in fives (one storey each) while the tower goes up. Written straight to the DOM. */
export function CountUp({ tier, playing }: { tier: TierId; playing: boolean }) {
  const node = useRef<HTMLSpanElement>(null);
  const { bps } = TIERS[tier];
  useLayoutEffect(() => {
    const el = node.current;
    if (!playing || !el || bps === 0) return;
    const { countA, countB } = beatsOf(tier);
    let start = -1;
    let frame = 0;
    const step = (now: number) => {
      if (start < 0) start = now;
      const q = climb(span(now - start, countA, countB));
      el.textContent = String(q >= 1 ? bps : Math.floor((q * bps) / 5) * 5);
      if (q < 1) frame = requestAnimationFrame(step);
    };
    el.textContent = '0';
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      el.textContent = String(bps);
    };
  }, [playing, tier, bps]);
  return (
    // The final number, invisible, holds the width from the start: nothing beside it moves.
    <span className="rv-count" data-final={bps}>
      <span className="rv-score__plus">+</span>
      <span ref={node}>{bps}</span>
    </span>
  );
}
