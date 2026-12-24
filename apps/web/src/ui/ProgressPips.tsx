import './progress.css';

export interface ProgressPipsProps {
  total?: number;
  /** Prompts already resolved. */
  done: number;
  /** 1-based number of the prompt on screen. */
  current: number;
  /** Total bps so far. */
  alpha: number;
  /** One 36 px row for the phone with the keyboard open: 4/7, pips, 180. */
  compact?: boolean;
}

export function ProgressPips({ total = 7, done, current, alpha, compact = false }: ProgressPipsProps) {
  return (
    <div className="q-progress" data-compact={compact || undefined}>
      <span className="visually-hidden">
        Prompt {current} of {total}. Alpha {alpha} basis points.
      </span>
      {compact ? (
        <span className="q-progress__label" aria-hidden="true">
          {current}/{total}
        </span>
      ) : null}
      <span className="q-progress__pips" aria-hidden="true">
        {Array.from({ length: total }, (_, i) => (
          <i
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed list.
            key={i}
            className="q-pip"
            data-state={i < done ? 'done' : i === current - 1 ? 'active' : 'open'}
          />
        ))}
      </span>
      {compact ? null : (
        <span className="q-progress__label" aria-hidden="true">
          Prompt {current} of {total}
        </span>
      )}
      <span className="q-progress__alpha" aria-hidden="true">
        {compact ? null : <span className="q-progress__label">Alpha</span>}
        <b>{alpha}</b>
        {compact ? null : <span className="q-progress__unit">bps</span>}
      </span>
    </div>
  );
}
