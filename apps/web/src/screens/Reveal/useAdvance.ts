import { useEffect, useRef } from 'react';
import { REVEAL_GUARD_MS } from '../../state/controller';

/** Controls that keep their own keys and taps while the reveal is up. */
const CONTROLS = 'a[href], button, input, select, textarea, summary, dialog, [role="dialog"]';
const QUIET = new Set(['Tab', 'Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'Escape', '?']);

/**
 * Keys and taps of the reveal (PLAN.md 1.7, 1.13). While the tower builds, any key or tap finishes it.
 * Afterwards Enter and Space move on. The game itself ignores the first 400 ms and key repeats.
 *
 * Every key handled here is cancelled, so one press can never also click the focused button.
 */
export function useAdvance({
  active,
  animating,
  advance,
}: {
  active: boolean;
  animating: boolean;
  advance: (repeat?: boolean) => void;
}) {
  const latest = useRef({ animating, advance });
  latest.current = { animating, advance };

  useEffect(() => {
    if (!active) return;
    const inDialog = (el: Element | null) =>
      Boolean(el?.closest('dialog, [role="dialog"]') ?? document.querySelector('dialog[open]'));
    let held = false;
    // By the time of the press, not of its handling: on a slow phone the first frames of the drawing can delay
    // a hasty second Enter past the game's own guard.
    const since = performance.now();
    const early = (e: Event) => e.timeStamp - since < REVEAL_GUARD_MS;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (QUIET.has(e.key) || inDialog(target)) return;
      const go = e.key === 'Enter' || e.key === ' ';
      if (!latest.current.animating) {
        if (!go) return;
        // Help, a link or any other control does its own thing.
        const control = target?.closest(CONTROLS);
        if (control && !control.matches('[data-reveal-next], .q-strip input')) return;
      }
      e.preventDefault();
      if (e.key === ' ') held = true;
      if (!early(e)) latest.current.advance(e.repeat);
    };
    // Browsers click a focused button when Space comes up again.
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key !== ' ' || !held) return;
      held = false;
      e.preventDefault();
    };
    // pointerup, not click: iOS sends no click to plain paper. A scroll ends in pointercancel instead.
    const onPointerUp = (e: PointerEvent) => {
      if (!latest.current.animating || !e.isPrimary || e.button !== 0 || early(e)) return;
      const target = e.target instanceof Element ? e.target : null;
      if (inDialog(target) || target?.closest(CONTROLS)) return;
      latest.current.advance(false);
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [active]);
}
