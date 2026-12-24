import type { ReactNode } from 'react';
import './chip.css';

export interface ChipProps {
  children: ReactNode;
  onClick: () => void;
  /** Set for filter chips: makes the chip a toggle and shows its state. */
  selected?: boolean;
  count?: number;
  /** A TierGlyph or other small mark before the text. */
  mark?: ReactNode;
  disabled?: boolean;
}

export function Chip({ children, onClick, selected, count, mark, disabled }: ChipProps) {
  return (
    <button type="button" className="q-chip" aria-pressed={selected} disabled={disabled} onClick={onClick}>
      {mark}
      <span>{children}</span>
      {count === undefined ? null : <span className="q-chip__count">{count}</span>}
    </button>
  );
}
