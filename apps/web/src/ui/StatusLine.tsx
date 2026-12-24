import type { ReactNode } from 'react';
import { useIsPhone } from './hooks';
import { OptionRow } from './OptionRow';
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
  /** beside: at the end of the line. below: options (chips), on phones in a second row. See OptionRow. */
  actionsAt?: 'beside' | 'below';
  /** Names the set of options: another set starts at its beginning. */
  optionsKey?: string;
}

/**
 * Takes the same height (one line on desktop, two on phones), so nothing moves when a message appears. Only a message
 * that a reader's own text settings make longer takes more: the Stage reads the height of [data-row].
 */
export function StatusLine({
  id,
  tone = 'quiet',
  children,
  short,
  actions,
  actionsAt = 'beside',
  optionsKey,
}: StatusLineProps) {
  return (
    <div className="q-status" data-row="" data-tone={tone} data-actions={actions ? actionsAt : undefined}>
      <div className="q-status__text" id={id} role="status">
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
      </div>
      {actions && actionsAt === 'below' ? <OptionRow key={optionsKey}>{actions}</OptionRow> : null}
      {actions && actionsAt === 'beside' ? <div className="q-status__actions">{actions}</div> : null}
    </div>
  );
}

/** The start of a text, at most `max` characters as a reader counts them. The cut never leaves a space before the dots. */
export function clip(text: string, max: number): string {
  const chars =
    typeof Intl.Segmenter === 'function'
      ? Array.from(new Intl.Segmenter().segment(text), (s) => s.segment)
      : Array.from(text);
  if (chars.length <= max) return text;
  return `${chars
    .slice(0, max - 1)
    .join('')
    .trimEnd()}…`;
}

/** Player text inside a message, in curly quotes; very long text is cut in the text itself, so its beginning always shows. */
export function Quoted({ children }: { children: string }) {
  const max = useIsPhone() ? 18 : 32;
  return (
    <span className="q-quoted">
      “<bdi>{clip(children.trim(), max)}</bdi>”
    </span>
  );
}
