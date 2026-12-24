import {
  type ReactNode,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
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
  /** Asked on close: what gets the focus instead of the opener, if anything. */
  returnFocus?: () => HTMLElement | null;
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
  returnFocus,
}: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const returnTo = useRef(returnFocus);
  returnTo.current = returnFocus;

  /** The press that opened it, until the dialog has had one of its own: the rest of a double-click is not for it. */
  const openedBy = useRef<{ x: number; y: number; at: number } | null>(null);
  const swallow = (e: ReactMouseEvent) => {
    const by = openedBy.current;
    if (!by) return;
    // The second tap of a finger may count as a first one: then it is told by its time and place.
    const soon = e.timeStamp - by.at < 400 && Math.hypot(e.clientX - by.x, e.clientY - by.y) < 24;
    if (e.detail > 1 || (e.detail === 1 && soon)) {
      e.preventDefault();
      e.stopPropagation();
    } else openedBy.current = null;
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per opening; refs are read at that moment.
  useEffect(() => {
    const el = dialog.current;
    if (!open || !el) return;
    const cause = window.event;
    openedBy.current =
      cause instanceof MouseEvent && cause.detail > 0
        ? { x: cause.clientX, y: cause.clientY, at: cause.timeStamp }
        : { x: 0, y: 0, at: Number.NEGATIVE_INFINITY };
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
      (returnTo.current?.() ?? opener)?.focus?.({ preventScroll: true });
    };
  }, [open]);

  // The focused control can go away while the dialog is open (a RETRY that is replaced by "Loading"). The page
  // behind is inert, so the focus would be nowhere.
  useEffect(() => {
    if (open && document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
  });

  if (!open) return null;
  return (
    <dialog
      ref={dialog}
      className={`q-dialog q-dialog--${width}`}
      aria-labelledby={titleId}
      onMouseDownCapture={swallow}
      onClickCapture={swallow}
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
          <KeycapButton size="sm" keycap="ESC" onClick={onClose}>
            Close
          </KeycapButton>
        </header>
        {toolbar ? <div className="q-dialog__toolbar">{toolbar}</div> : null}
        <DialogBody titleId={titleId}>{children}</DialogBody>
      </div>
    </dialog>
  );
}

/** Joins the tab order while there is more than fits, so that the keyboard can scroll a page of plain text. */
function DialogBody({ titleId, children }: { titleId: string; children: ReactNode }) {
  const body = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);

  useLayoutEffect(() => {
    const el = body.current;
    if (!el || !content.current) return;
    const read = () => setScrolls(el.scrollHeight > el.clientHeight);
    read();
    // jsdom has none.
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    ro.observe(content.current);
    return () => ro.disconnect();
  }, []);

  return (
    <div
      ref={body}
      className="q-dialog__body"
      {...(scrolls ? { tabIndex: 0, role: 'region', 'aria-labelledby': titleId } : {})}
    >
      <div ref={content}>{children}</div>
    </div>
  );
}
