import type { ReactNode } from 'react';
import './banner.css';
import { KeycapButton } from './KeycapButton';

export interface BannerProps {
  /** error blocks progress and is announced at once (role alert); info is polite. */
  tone?: 'info' | 'error';
  children: ReactNode;
  action?: { label: string; onClick: () => void; busy?: boolean };
}

export function Banner({ tone = 'info', children, action }: BannerProps) {
  return (
    <div className="q-banner" data-tone={tone} role={tone === 'error' ? 'alert' : 'status'}>
      <p className="q-banner__text">{children}</p>
      {action ? (
        <KeycapButton size="sm" onClick={action.onClick} busy={action.busy ?? false}>
          {action.label}
        </KeycapButton>
      ) : null}
    </div>
  );
}
