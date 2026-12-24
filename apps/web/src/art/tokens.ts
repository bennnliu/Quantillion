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
  none: ['#C9CFD6', '#C9CFD6'],
  consensus: ['#8FD0E4', '#A9B4E2'],
  crowded: ['#DDC9A2', '#B4B2C6'],
  offindex: ['#4FC4DE', '#6C8FE0'],
  edge: ['#24B2DA', '#3A48C8'],
  darkpool: ['#1C86C9', '#2B2A86'],
  fattail: ['#1F78D2', '#8A3FA6'],
};

/** Glass pigments, light to deep. Crowded Trade is mixed with buff here: plain grey reads as switched off. */
export const PIGMENT: Record<TierId, readonly [string, string]> = {
  none: TIERS.none.wash,
  consensus: TIERS.consensus.wash,
  crowded: ['#EDE3D0', '#CFBA9C'],
  offindex: TIERS.offindex.wash,
  edge: TIERS.edge.wash,
  darkpool: TIERS.darkpool.wash,
  fattail: TIERS.fattail.wash,
};
