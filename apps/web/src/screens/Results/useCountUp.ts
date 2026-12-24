import { useEffect, useRef, useState } from 'react';

const COUNT_MS = 1_000;

/** Counts from zero to `target` once, on mount. A later change of target, or `animate` false, shows it at once. */
export function useCountUp(target: number, animate: boolean): number {
  const [value, setValue] = useState(animate ? 0 : target);
  const first = useRef(target);
  useEffect(() => {
    if (!animate || target !== first.current) {
      setValue(target);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / COUNT_MS));
      setValue(Math.round(target * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, animate]);
  return value;
}
