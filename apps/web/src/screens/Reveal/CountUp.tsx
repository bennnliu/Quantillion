import { formatMoney, PROFIT_PER_FLOOR, TIERS, type TierId } from '@quantillion/shared';
import { useLayoutEffect, useRef } from 'react';
import { span } from '../../art';
import { beatsOf, climb } from './verdict';

/**
 * The profit, climbing one storey ($50) at a time while the tower goes up. It starts at the first one: a $0 would read
 * like the result. Written straight to the DOM.
 */
export function CountUp({ tier, playing }: { tier: TierId; playing: boolean }) {
  const node = useRef<HTMLSpanElement>(null);
  const { profit } = TIERS[tier];
  useLayoutEffect(() => {
    const el = node.current;
    if (!playing || !el || profit === 0) return;
    const { countA, countB } = beatsOf(tier);
    let start = -1;
    let frame = 0;
    const step = (now: number) => {
      if (start < 0) start = now;
      const q = climb(span(now - start, countA, countB));
      el.textContent = formatMoney(
        q >= 1 ? profit : Math.max(1, Math.floor((q * profit) / PROFIT_PER_FLOOR)) * PROFIT_PER_FLOOR,
      );
      if (q < 1) frame = requestAnimationFrame(step);
    };
    el.textContent = formatMoney(PROFIT_PER_FLOOR);
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      el.textContent = formatMoney(profit);
    };
  }, [playing, tier, profit]);
  return (
    // The final number, invisible, holds the width from the start: nothing beside it moves.
    <span className="rv-count" data-final={formatMoney(profit)}>
      {profit > 0 ? <span className="rv-score__plus">+</span> : null}
      <span ref={node}>{formatMoney(profit)}</span>
    </span>
  );
}
