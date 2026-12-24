import { type ReactNode, type RefObject, useEffect, useId, useRef } from 'react';
import './dialog.css';
import { KeycapButton } from './KeycapButton';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Small line under the title, e.g. "152 accepted answers". */
  subtitle?: ReactNode;
  /** Controls that stay put while the body scrolls (search, filters). */
  toolbar?: ReactNode;
  children: ReactNode;
  width?: 'narrow' | 'wide';
  /** Focused on open. Default: the dialog heading, so the text is read from the top. */
  initialFocus?: RefObject<HTMLElement | null>;
}

const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/** Modal sheet. Traps focus, closes on Esc, the Close button or a press outside, and returns focus to its opener. */
export function Dialog({
  open,
  onClose,
  title,
  subtitle,
  toolbar,
  children,
  width = 'narrow',
  initialFocus,
}: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId();

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per opening; refs are read at that moment.
  useEffect(() => {
    const el = dialog.current;
    if (!open || !el) return;
    const opener = document.activeElement as HTMLElement | null;
    const page = document.documentElement;
    const bar = window.innerWidth - page.clientWidth;
    const before = { overflow: page.style.overflow, paddingRight: page.style.paddingRight };
    // jsdom has no showModal.
    if (typeof el.showModal === 'function') el.showModal();
    else el.setAttribute('open', '');
    page.style.overflow = 'hidden';
    if (bar > 0) page.style.paddingRight = `${bar}px`;
    (initialFocus?.current ?? heading.current)?.focus({ preventScroll: true });
    return () => {
      Object.assign(page.style, before);
      if (typeof el.close === 'function') el.close();
      else el.removeAttribute('open');
      opener?.focus?.({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;
  return (
    <dialog
      ref={dialog}
      className={`q-dialog q-dialog--${width}`}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialog.current) onClose();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
          return;
        }
        if (e.key !== 'Tab' || !dialog.current) return;
        const items = [...dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
        const first = items[0];
        const last = items.at(-1);
        const at = document.activeElement;
        if (e.shiftKey && (at === first || at === heading.current)) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && at === last) {
          e.preventDefault();
          first?.focus();
        }
      }}
    >
      <div className="q-dialog__sheet">
        <header className="q-dialog__head">
          <div className="q-dialog__titles">
            <h2 className="t-heading" id={titleId} ref={heading} tabIndex={-1}>
              {title}
            </h2>
            {subtitle ? <p className="t-caption">{subtitle}</p> : null}
          </div>
          <KeycapButton size="sm" keycap="ESC" onClick={onClose} aria-label="Close">
            Close
          </KeycapButton>
        </header>
        {toolbar ? <div className="q-dialog__toolbar">{toolbar}</div> : null}
        <div className="q-dialog__body">{children}</div>
      </div>
    </dialog>
  );
}
