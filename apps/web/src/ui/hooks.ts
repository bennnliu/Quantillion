import { useEffect, useSyncExternalStore } from 'react';

/** Below this visual viewport height the layout is in keyboard mode (PLAN.md 1.12). */
export const KEYBOARD_MODE_BELOW = 520;

export interface VisualViewportInfo {
  width: number;
  height: number;
  /** Distance the visual viewport is scrolled inside the layout viewport (iOS with the keyboard open). */
  offsetTop: number;
  /** True when the visible area is under 520 px tall. */
  keyboard: boolean;
}

const SERVER: VisualViewportInfo = { width: 1280, height: 800, offsetTop: 0, keyboard: false };
let current: VisualViewportInfo | null = null;

function measure(): VisualViewportInfo {
  const vv = window.visualViewport;
  // Pinch zoom also shrinks the visual viewport; multiplying by the scale keeps the layout still.
  const scale = vv?.scale ?? 1;
  const width = Math.round((vv?.width ?? window.innerWidth) * scale);
  const height = Math.round((vv?.height ?? window.innerHeight) * scale);
  const offsetTop = scale > 1.01 ? 0 : Math.max(0, Math.round(vv?.offsetTop ?? 0));
  if (current && current.width === width && current.height === height && current.offsetTop === offsetTop)
    return current;
  current = { width, height, offsetTop, keyboard: height < KEYBOARD_MODE_BELOW };
  return current;
}

function subscribeViewport(notify: () => void): () => void {
  const vv = window.visualViewport;
  vv?.addEventListener('resize', notify);
  vv?.addEventListener('scroll', notify);
  window.addEventListener('resize', notify);
  return () => {
    vv?.removeEventListener('resize', notify);
    vv?.removeEventListener('scroll', notify);
    window.removeEventListener('resize', notify);
  };
}

/**
 * Tracks the visual viewport and publishes it to CSS on <html>: `--vvh`, `--vvt` and
 * `data-keyboard="open"`, which also switches the type tokens to their keyboard sizes.
 */
export function useVisualViewport(): VisualViewportInfo {
  const info = useSyncExternalStore(subscribeViewport, measure, () => SERVER);
  useEffect(() => {
    const el = document.documentElement;
    el.style.setProperty('--vvh', `${info.height}px`);
    el.style.setProperty('--vvt', `${info.offsetTop}px`);
    if (info.keyboard) el.dataset.keyboard = 'open';
    else delete el.dataset.keyboard;
  }, [info]);
  return info;
}

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia?.(query);
      list?.addEventListener('change', notify);
      return () => list?.removeEventListener('change', notify);
    },
    () => window.matchMedia?.(query)?.matches ?? false,
    () => false,
  );
}

export const usePrefersReducedMotion = () => useMediaQuery('(prefers-reduced-motion: reduce)');
/** Matches the CSS breakpoint used by every primitive. */
export const useIsPhone = () => useMediaQuery('(max-width: 767.98px)');
