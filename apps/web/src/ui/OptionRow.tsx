import { type FocusEvent, type ReactNode, useLayoutEffect, useRef } from 'react';
import { NextIcon } from './icons';

/** Width of the fade at a cut end of the row (status.css), and a little air. */
const FADE = 28;

/**
 * The options of a question, on one row of a fixed height. When they are wider than the row, it gives up in this order:
 * chips on one line, the long wording of the question (beside them, or when it is itself too long), and last the full view:
 * then the row scrolls (swipe, wheel, Tab) and a button at its end goes on, and from the end back to the start.
 * The button has a place of its own, so a press too many never lands on an answer.
 */
export function OptionRow({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const box = root.current;
    const el = row.current;
    const line = box?.parentElement;
    if (!box || !el || !line) return;
    const wide = () => el.scrollWidth > el.clientWidth + 1;
    const ends = () => {
      box.toggleAttribute('data-before', el.scrollLeft > 1);
      box.toggleAttribute('data-after', el.scrollLeft < el.scrollWidth - el.clientWidth - 1);
    };
    const measure = () => {
      const at = el.scrollLeft;
      box.removeAttribute('data-scrolls');
      line.removeAttribute('data-brief');
      line.removeAttribute('data-two-line');
      if (wide()) line.setAttribute('data-two-line', '');
      if (wide() && getComputedStyle(line).flexDirection === 'row') line.setAttribute('data-brief', '');
      // Above the chips, on a narrow phone, a long quote or wide letters leave no room for the long wording either.
      const text = line.firstElementChild;
      if (text && text.scrollWidth > text.clientWidth + 1) line.setAttribute('data-brief', '');
      if (wide()) box.setAttribute('data-scrolls', '');
      if (el.scrollLeft !== at) el.scrollLeft = at;
      ends();
    };
    measure();
    // React's own wheel listener cannot cancel the scrolling of the page.
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY) || !wide()) return;
      e.preventDefault();
      el.scrollLeft += e.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? e.deltaY : Math.sign(e.deltaY) * 100;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('scroll', ends, { passive: true });
    // Also when the lettering changes: the web font arrives, or a reader sets another spacing.
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    for (const part of [line, ...line.children, ...el.children]) watch?.observe(part);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('scroll', ends);
      watch?.disconnect();
      line.removeAttribute('data-brief');
      line.removeAttribute('data-two-line');
    };
  }, []);

  /** Browsers leave an option that is cut where it is. Not on a press: the option must not move away under it. */
  const reveal = (e: FocusEvent<HTMLElement>) => {
    const el = row.current;
    if (!el || !e.target.matches(':focus-visible')) return;
    const [view, option] = [el.getBoundingClientRect(), e.target.getBoundingClientRect()];
    if (option.left < view.left + FADE) el.scrollLeft += option.left - view.left - FADE;
    else if (option.right > view.right - FADE)
      el.scrollLeft += Math.min(option.right - view.right + FADE, option.left - view.left - FADE);
  };

  const turn = () => {
    const el = row.current;
    if (!el) return;
    const { left, right } = el.getBoundingClientRect();
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // The first option that is cut comes to the start of the row, clear of the fade.
    const cut = [...el.children].find((option) => option.getBoundingClientRect().right > right + 1);
    const back = !cut || !root.current?.hasAttribute('data-after');
    const to = back ? 0 : el.scrollLeft + cut.getBoundingClientRect().left - left - FADE;
    el.scrollTo({ left: to, behavior: calm ? 'instant' : 'smooth' });
  };

  return (
    <div className="q-options" ref={root}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: only brings the option with the focus into view. */}
      <div className="q-status__actions" ref={row} onFocus={reveal}>
        {children}
      </div>
      {/* For pointers only: Tab goes from option to option and brings each into view. */}
      <button
        type="button"
        className="q-options__turn"
        tabIndex={-1}
        aria-hidden="true"
        // The box keeps the focus, so the phone keyboard stays open.
        onMouseDown={(e) => e.preventDefault()}
        onClick={turn}
      >
        <NextIcon />
      </button>
    </div>
  );
}

/** An option in two parts of about the same width, which stand below one another when the row is narrow. */
export function OptionText({ children }: { children: string }) {
  const words = children.split(' ');
  let best = 0;
  let width = Number.POSITIVE_INFINITY;
  for (let i = 1; i < words.length; i++) {
    const longer = Math.max(words.slice(0, i).join(' ').length, words.slice(i).join(' ').length);
    if (longer < width) [best, width] = [i, longer];
  }
  if (best === 0) return children;
  return (
    <>
      <span className="q-options__part">{words.slice(0, best).join(' ')}</span>{' '}
      <span className="q-options__part">{words.slice(best).join(' ')}</span>
    </>
  );
}
