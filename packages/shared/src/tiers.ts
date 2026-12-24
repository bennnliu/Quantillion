export const SCORING_TIER_IDS = ['consensus', 'crowded', 'offindex', 'edge', 'darkpool', 'fattail'] as const;
export type ScoringTierId = (typeof SCORING_TIER_IDS)[number];
/** Ascending by points. */
export const TIER_IDS = ['none', ...SCORING_TIER_IDS] as const;
export type TierId = (typeof TIER_IDS)[number];

export interface TierDef {
  id: TierId;
  /** 0 (none) to 6 (fattail). Sort key and tower-type index. */
  order: number;
  /** Player-facing name. The only name used anywhere in the UI. */
  name: string;
  /** Basis points of alpha scored. */
  bps: number;
  /** Storeys drawn; one storey = 5 bps. */
  floors: number;
  /** Drawing label for the tower type (annotation and alt text only). */
  structure: string;
  /** One-line verdict shown on the reveal. */
  line: string;
  /** Character used for this tier in the share string. */
  glyph: string;
  /** Text colour on paper (>= 4.5:1 on #F6F4EE). */
  ink: string;
  /** Watercolour pigment for the glazing, light to deep. */
  wash: readonly [string, string];
}

export const TIERS: Record<TierId, TierDef> = {
  none: {
    id: 'none',
    order: 0,
    name: 'No Fill',
    bps: 0,
    floors: 0,
    structure: 'Vacant lot',
    glyph: '·',
    ink: '#5B6B82',
    wash: ['#E4E7EA', '#C9CFD6'],
    line: 'The clock closed before an answer filled.',
  },
  consensus: {
    id: 'consensus',
    order: 1,
    name: 'Consensus',
    bps: 10,
    floors: 2,
    structure: 'Pavilion',
    glyph: '▁',
    ink: '#3A6F8C',
    wash: ['#DCEEF6', '#B9DDED'],
    line: 'The answer the whole street gives.',
  },
  crowded: {
    id: 'crowded',
    order: 2,
    name: 'Crowded Trade',
    bps: 15,
    floors: 3,
    structure: 'Scaffold',
    glyph: '▂',
    ink: '#8A5300',
    wash: ['#EDE3D0', '#CFBA9C'],
    line: 'It felt contrarian. Everyone else felt it too.',
  },
  offindex: {
    id: 'offindex',
    order: 3,
    name: 'Off-Index',
    bps: 30,
    floors: 6,
    structure: 'Low-rise',
    glyph: '▃',
    ink: '#1F6FB5',
    wash: ['#A9D8EE', '#6FBBE2'],
    line: 'A step away from the benchmark.',
  },
  edge: {
    id: 'edge',
    order: 4,
    name: 'Edge',
    bps: 60,
    floors: 12,
    structure: 'Mid-rise',
    glyph: '▅',
    ink: '#1552C4',
    wash: ['#5FAEE0', '#2B7FD0'],
    line: 'Few desks carry this position.',
  },
  darkpool: {
    id: 'darkpool',
    order: 5,
    name: 'Dark Pool',
    bps: 85,
    floors: 17,
    structure: 'High-rise',
    glyph: '▇',
    ink: '#1B2F7A',
    wash: ['#2F6FCB', '#123A8C'],
    line: 'Almost nobody saw this print.',
  },
  fattail: {
    id: 'fattail',
    order: 6,
    name: 'Fat Tail',
    bps: 100,
    floors: 20,
    structure: 'Spire',
    glyph: '█',
    ink: '#6A3FA0',
    wash: ['#1D47A6', '#5B2E86'],
    line: 'The one-per-sheet answer. Far out in the tail.',
  },
};

/** Tier given to every listed answer that the author did not rank by hand. */
export const DEFAULT_TIER: ScoringTierId = 'darkpool';
export const JACKPOT_TIER: ScoringTierId = 'fattail';

export function bpsOf(tier: TierId): number {
  return TIERS[tier].bps;
}
export function isTierId(v: unknown): v is TierId {
  return typeof v === 'string' && (TIER_IDS as readonly string[]).includes(v);
}
