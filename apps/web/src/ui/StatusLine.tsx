import type { ReactNode } from 'react';
import './status.css';

export interface StatusLineProps {
  id?: string;
  /** quiet: hints. note: feedback the player acts on. error: vermilion, for connection trouble. */
  tone?: 'quiet' | 'note' | 'error';
  /** The message. Empty keeps the reserved height. */
  children?: ReactNode;
  /** Shorter wording for phones; screen readers always get `children`. */
  short?: ReactNode;
  /** A Confirm button or option chips. */
  actions?: ReactNode;
  /** beside: at the end of the line. below: on phones, a second row that scrolls sideways (chips). */
  actionsAt?: 'beside' | 'below';
}

/** Always takes the same height (one line on desktop, two on phones), so nothing moves when a message appears. */
export function StatusLine({ id, tone = 'quiet', children, short, actions, actionsAt = 'beside' }: StatusLineProps) {
  return (
    <div className="q-status" data-tone={tone} data-actions={actions ? actionsAt : undefined}>
      <p className="q-status__text" id={id} role="status">
        {short ? (
          <>
            <span className="q-status__full">{children}</span>
            <span className="only-phone" aria-hidden="true">
              {short}
            </span>
          </>
        ) : (
          children
        )}
      </p>
      {actions ? <div className="q-status__actions">{actions}</div> : null}
    </div>
  );
}

/** Player text inside a message, in curly quotes; very long text is cut with an ellipsis. */
export function Quoted({ children }: { children: string }) {
  return (
    <span className="q-quoted">
      “<span className="q-quoted__text">{children}</span>”
    </span>
  );
}
