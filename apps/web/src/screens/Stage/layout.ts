import { useIsPhone, useVisualViewport } from '../../ui';

/** wide: 768 px and up. phone: below. keyboard: any width with less than 520 px of visible height. */
export type StageLayout = 'wide' | 'phone' | 'keyboard';

/** Wide sheets below this height use tighter rows. */
const SHORT_BELOW = 800;

/** Too low for an axis that can be read: phones get the mini skyline, wide sheets the compact one. */
const LOW_BELOW = { wide: 650, phone: 600, keyboard: Number.POSITIVE_INFINITY };
/** Small phones with a tall keyboard: the skyline makes way for the prompt during a round. */
const TINY_BELOW = 400;

export interface StageMetrics {
  layout: StageLayout;
  short: boolean;
  low: boolean;
  tiny: boolean;
}

export function useStageLayout(): StageMetrics {
  const { keyboard, height } = useVisualViewport();
  const phone = useIsPhone();
  const layout = keyboard ? 'keyboard' : phone ? 'phone' : 'wide';
  return {
    layout,
    short: height < (layout === 'phone' ? 700 : SHORT_BELOW),
    low: height < LOW_BELOW[layout],
    tiny: phone && height < TINY_BELOW,
  };
}
