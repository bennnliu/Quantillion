import { useEffect, useRef, useState } from 'react';
import './timer.css';
import { usePrefersReducedMotion } from './hooks';

export interface TimerLineProps {
  /** countdown: full line, "CLOCK STARTS IN n". running: the line shrinks. closed: empty line at 0 s. */
  phase: 'countdown' | 'running' | 'closed';
  /** Server time (ms) at which the current phase ends: startsAt while counting down, deadlineAt while running. */
  endsAt: number;
  /** Length of the answering window. */
  durationMs: number;
  /** Server-corrected clock. Must be a stable reference. */
  now?: () => number;
  /** Overrides the system setting. */
  reducedMotion?: boolean;
}

const URGENT_S = 5;

/**
 * The clock, drawn as a dimension line that measures the command strip below it.
 * It shrinks toward its centre; each tick on the track is five seconds.
 * Text and scale are written straight to the DOM, so the parent never re-renders per frame.
 */
export function TimerLine({ phase, endsAt, durationMs, now = Date.now, reducedMotion }: TimerLineProps) {
  const root = useRef<HTMLDivElement>(null);
  const number = useRef<HTMLSpanElement>(null);
  const system = usePrefersReducedMotion();
  const stepped = reducedMotion ?? system;
  const [spoken, setSpoken] = useState('');

  useEffect(() => {
    let frame = 0;
    let shown = -1;
    const draw = () => {
      const el = root.current;
      if (!el || !number.current) return;
      const ms = phase === 'closed' ? 0 : Math.max(0, endsAt - now());
      const s = Math.ceil(ms / 1000);
      const f = phase === 'countdown' ? 1 : Math.min(1, (stepped ? s * 1000 : ms) / durationMs);
      el.style.setProperty('--f', f.toFixed(4));
      if (s !== shown) {
        // Speak on the crossing only, not when a reload lands in the middle of a round.
        if (phase === 'running' && (s === 10 || s === URGENT_S) && shown === s + 1) setSpoken(`${s} seconds`);
        shown = s;
        number.current.textContent = phase === 'countdown' ? String(Math.max(1, s)) : `${s} s`;
        el.dataset.urgent = String(phase !== 'countdown' && s <= URGENT_S);
      }
      if (ms > 0) frame = requestAnimationFrame(draw);
    };
    setSpoken('');
    draw();
    return () => cancelAnimationFrame(frame);
  }, [phase, endsAt, durationMs, now, stepped]);

  const ticks = Math.min(12, Math.max(1, Math.round(durationMs / 5000)));
  const half = (side: 'l' | 'r') => (
    <span className={`q-timer__half q-timer__half--${side}`}>
      {Array.from({ length: ticks }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: fixed list.
        <i key={i} className="q-timer__tick" style={{ '--at': (i + 1) / ticks } as React.CSSProperties} />
      ))}
      <i className="q-timer__bar" />
      <i className="q-timer__slash" />
    </span>
  );

  return (
    <div className="q-timer" ref={root} data-phase={phase}>
      <div className="q-timer__draw" aria-hidden="true">
        {half('l')}
        <span className="q-timer__label">
          {phase === 'countdown' ? <span className="q-timer__lead">Clock starts in</span> : null}
          <span className="q-timer__num" ref={number} />
        </span>
        {half('r')}
      </div>
      <span className="visually-hidden" role="status">
        {spoken}
      </span>
    </div>
  );
}
