import { type RefObject, useLayoutEffect } from 'react';
import { useIsPhone, useVisualViewport } from '../../ui';

/** wide: 768 px and up. phone: below. keyboard: any width with less than 520 px of visible height. */
export type StageLayout = 'wide' | 'phone' | 'keyboard';

/** Wide sheets below this height use tighter rows. */
const SHORT_BELOW = { wide: 800, phone: 700, keyboard: Number.POSITIVE_INFINITY };
/** Too low for an axis that can be read: phones get the mini skyline, wide sheets the compact one. */
const LOW_BELOW = { wide: 650, phone: 600, keyboard: Number.POSITIVE_INFINITY };
/** Height and width from which a low window puts the words and the drawing side by side. */
const SPLIT = { width: 560, height: 300 };
/** Narrow and lower than this: the drawing makes way for the words. */
const TINY_BELOW = 400;
/** Lower still: the clock moves up into the masthead row. */
const BAR_BELOW = 300;

export interface StageMetrics {
  layout: StageLayout;
  height: number;
  /*
   * What a sheet gives up as it gets lower, always in this order:
   *   short  air between the rows, and the largest type
   *   low    the full chart with its axis and title block
   *   split  (landscape) nothing more: the drawing moves beside the words
   *   tiny   (portrait) the drawing
   *   bar    the clock's own row
   */
  short: boolean;
  low: boolean;
  split: boolean;
  tiny: boolean;
  bar: boolean;
  /** Wide sheets: the drawing takes what the words leave. Its lines and lettering grow by `zoom` on large windows. */
  sky: { width: number; height: number; zoom: number };
}

/** The skyline draws at most 0.32 px per dollar: from here on it is enlarged instead. */
const DRAWING = { width: 1200, height: 490 };

export function stageMetrics(width: number, height: number): StageMetrics {
  const layout = height < 520 ? 'keyboard' : width < 768 ? 'phone' : 'wide';
  const keyboard = layout === 'keyboard';
  const split = keyboard && width >= SPLIT.width && height >= SPLIT.height;
  // Narrow sheets have the title block in a row of its own.
  const room = Math.min(height - (width < 1000 ? 544 : 500), height * 0.52);
  const zoom = Math.min(2, Math.max(1, Math.min(room / DRAWING.height, (width - 220) / 1040)));
  return {
    layout,
    height,
    short: height < SHORT_BELOW[layout],
    low: height < LOW_BELOW[layout],
    split,
    tiny: keyboard && !split && height < TINY_BELOW,
    bar: height < BAR_BELOW,
    sky: {
      width: Math.round(Math.min(DRAWING.width * zoom, width - (width < 1000 ? 64 : 220))),
      height: Math.round(Math.max(0, Math.min(room, DRAWING.height * zoom))),
      zoom: Math.round(zoom * 1000) / 1000,
    },
  };
}

export function useStageLayout(): StageMetrics {
  const { height, width } = useVisualViewport();
  const phone = useIsPhone();
  // The media query decides about 768 px, so that script and styles never disagree by a fraction.
  return stageMetrics(phone ? Math.min(width, 767) : Math.max(width, 768), height);
}

/** Sizes in the ladder of `[data-fit]` in stage.css. */
const FIT_STEPS = 10;

/**
 * Prompts and rules have any length, the row they stand in has not. Steps `data-fit` up until every line fits, so that
 * text gives up size and never a line. If even the last step is too long the block scrolls.
 */
export function useFit(ref: RefObject<HTMLElement | null>, text: string): void {
  // biome-ignore lint/correctness/useExhaustiveDependencies: another text is measured again.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const tooLong = () => {
      const shown = [...el.children].filter((c): c is HTMLElement => (c as HTMLElement).offsetHeight > 0);
      const first = shown[0];
      const last = shown.at(-1);
      return !!first && !!last && last.offsetTop + last.offsetHeight - first.offsetTop > el.clientHeight;
    };
    const measure = () => {
      let step = 0;
      do el.dataset.fit = String(step);
      while (tooLong() && ++step < FIT_STEPS);
      el.toggleAttribute('data-long', step === FIT_STEPS);
    };
    measure();
    let live = true;
    // Lettering in the fallback font has another width: measure again when the real one arrives.
    const refit = () => live && measure();
    document.fonts?.ready.then(refit);
    document.fonts?.addEventListener?.('loadingdone', refit);
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    watch?.observe(el);
    return () => {
      live = false;
      document.fonts?.removeEventListener?.('loadingdone', refit);
      watch?.disconnect();
    };
  }, [ref, text]);
}
