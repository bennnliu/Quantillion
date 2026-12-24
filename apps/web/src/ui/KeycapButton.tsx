import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import './button.css';
import { CheckIcon, EnterIcon } from './icons';

export interface KeycapButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** primary: one per screen. secondary: ruled. quiet: underlined text. */
  variant?: 'primary' | 'secondary' | 'quiet';
  size?: 'md' | 'sm';
  /** Key drawn at the right: 'enter', 'check', or a short label such as 'ESC'. Decorative. */
  keycap?: 'enter' | 'check' | (string & {});
  /** Keeps focus and size, ignores clicks. */
  busy?: boolean;
  full?: boolean;
  children: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

export function KeycapButton({
  variant = 'secondary',
  size = 'md',
  keycap,
  busy = false,
  full = false,
  className = '',
  onClick,
  children,
  ref,
  ...rest
}: KeycapButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      ref={ref}
      className={`q-btn q-btn--${variant} q-btn--${size} ${full ? 'q-btn--full' : ''} ${className}`}
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      onClick={(e) => {
        if (busy) e.preventDefault();
        else onClick?.(e);
      }}
    >
      <span className="q-btn__label">{children}</span>
      {keycap ? (
        <span className="q-btn__key" aria-hidden="true">
          {keycap === 'enter' ? <EnterIcon /> : keycap === 'check' ? <CheckIcon /> : keycap}
        </span>
      ) : null}
    </button>
  );
}
