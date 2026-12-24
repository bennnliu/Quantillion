import { type ReactNode, useEffect, useRef } from 'react';
import './banner.css';
import { KeycapButton } from './KeycapButton';

export interface BannerProps {
  /** error blocks progress and is announced at once (role alert); info is polite. */
  tone?: 'info' | 'error';
  children: ReactNode;
  action?: { label: string; onClick: () => void; busy?: boolean };
  /** The action is the one thing to do now: it takes the focus when the banner appears, so Enter presses it. */
  autoFocus?: boolean;
}

export function Banner({ tone = 'info', children, action, autoFocus = false }: BannerProps) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (autoFocus) button.current?.focus({ preventScroll: true });
  }, [autoFocus]);
  return (
    <div className="q-banner" data-row="" data-tone={tone} role={tone === 'error' ? 'alert' : 'status'}>
      <div className="q-banner__text">{children}</div>
      {action ? (
        <KeycapButton ref={button} size="sm" onClick={action.onClick} busy={action.busy ?? false}>
          {action.label}
        </KeycapButton>
      ) : null}
    </div>
  );
}
