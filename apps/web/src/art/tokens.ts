import { TIERS, type TierId } from '@quantillion/shared';

export const INK = '#132238';
export const INK2 = '#48586E';
export const INK3 = '#5B6B82';
export const RULE = '#76869D';
export const BLUE = '#1552C4';
export const AMBER_INK = '#8A5300';
export const PENCIL = '#4F7FAE';
export const PAPER = '#F6F4EE';
export const PAPER_RGB: readonly [number, number, number] = [246, 244, 238];

export const SERIF = "'Newsreader Variable', Newsreader, Georgia, serif";
export const MONO = "'IBM Plex Mono', ui-monospace, Menlo, monospace";
export const HAND = "'Architects Daughter', 'Bradley Hand', cursive";

/** Third pigment dropped into the wet wash of each tier, so the glass is never one flat hue. */
export const ACCENT: Record<TierId, readonly [string, string]> = {
  miss: ['#C9CFD6', '#C9CFD6'],
  obvious: ['#8FD0E4', '#A9B4E2'],
  popular: ['#DDC9A2', '#B4B2C6'],
  uncommon: ['#4FC4DE', '#6C8FE0'],
  rare: ['#24B2DA', '#3A48C8'],
  veryrare: ['#1C86C9', '#2B2A86'],
  jackpot: ['#1F78D2', '#8A3FA6'],
};

/** Glass pigments, light to deep. */
export const PIGMENT: Record<TierId, readonly [string, string]> = {
  miss: TIERS.miss.wash,
  obvious: TIERS.obvious.wash,
  popular: TIERS.popular.wash,
  uncommon: TIERS.uncommon.wash,
  rare: TIERS.rare.wash,
  veryrare: TIERS.veryrare.wash,
  jackpot: TIERS.jackpot.wash,
};
