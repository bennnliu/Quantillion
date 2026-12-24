import { formatMoney, speakMoney } from '@quantillion/shared';
import './progress.css';

export interface ProgressPipsProps {
  total?: number;
  /** Prompts already resolved. */
  done: number;
  /** 1-based number of the prompt on screen. */
  current: number;
  /** Dollars made so far. */
  profit: number;
  /** One 36 px row for the phone with the keyboard open: 4/7, pips, $1,800. */
  compact?: boolean;
}

export function ProgressPips({ total = 7, done, current, profit, compact = false }: ProgressPipsProps) {
  return (
    <div className="q-progress" data-compact={compact || undefined}>
      <span className="visually-hidden">
        Prompt {current} of {total}. Profit {speakMoney(profit)}.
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
          <span className="q-progress__word">Prompt </span>
          {current} of {total}
        </span>
      )}
      <span className="q-progress__profit" aria-hidden="true">
        {compact ? null : <span className="q-progress__label">Profit</span>}
        <b>{formatMoney(profit)}</b>
      </span>
    </div>
  );
}
