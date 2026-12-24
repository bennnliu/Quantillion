export const SCORING_TIER_IDS = ['obvious', 'popular', 'uncommon', 'rare', 'veryrare', 'jackpot'] as const;
export type ScoringTierId = (typeof SCORING_TIER_IDS)[number];
/** Ascending by profit. */
export const TIER_IDS = ['miss', ...SCORING_TIER_IDS] as const;
export type TierId = (typeof TIER_IDS)[number];

export interface TierDef {
  id: TierId;
  /** 0 (miss) to 6 (jackpot). Sort key and tower-type index. */
  order: number;
  /** Player-facing name. The only name used anywhere in the UI. */
  name: string;
  /** Dollars this answer makes. Play money: it is simply the score. */
  profit: number;
  /** Storeys drawn; one storey = $50 (PROFIT_PER_FLOOR). */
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
  miss: {
    id: 'miss',
    order: 0,
    name: 'Miss',
    profit: 0,
    floors: 0,
    structure: 'Vacant lot',
    glyph: '·',
    ink: '#5B6B82',
    wash: ['#E4E7EA', '#C9CFD6'],
    line: 'The clock closed before an answer landed.',
  },
  obvious: {
    id: 'obvious',
    order: 1,
    name: 'Obvious',
    profit: 100,
    floors: 2,
    structure: 'Pavilion',
    glyph: '▁',
    ink: '#3A6F8C',
    wash: ['#DCEEF6', '#B9DDED'],
    line: 'The answer the whole street gives.',
  },
  popular: {
    id: 'popular',
    order: 2,
    name: 'Popular',
    profit: 150,
    floors: 3,
    structure: 'Scaffold',
    glyph: '▂',
    ink: '#8A5300',
    wash: ['#EDE3D0', '#CFBA9C'],
    line: 'It felt clever. Everyone else thought so too.',
  },
  uncommon: {
    id: 'uncommon',
    order: 3,
    name: 'Uncommon',
    profit: 300,
    floors: 6,
    structure: 'Low-rise',
    glyph: '▃',
    ink: '#1F6FB5',
    wash: ['#A9D8EE', '#6FBBE2'],
    line: 'A step away from the crowd.',
  },
  rare: {
    id: 'rare',
    order: 4,
    name: 'Rare',
    profit: 600,
    floors: 12,
    structure: 'Mid-rise',
    glyph: '▅',
    ink: '#1552C4',
    wash: ['#5FAEE0', '#2B7FD0'],
    line: 'Few people think of this one.',
  },
  veryrare: {
    id: 'veryrare',
    order: 5,
    name: 'Very rare',
    profit: 850,
    floors: 17,
    structure: 'High-rise',
    glyph: '▇',
    ink: '#1B2F7A',
    wash: ['#2F6FCB', '#123A8C'],
    line: 'Almost nobody says this.',
  },
  jackpot: {
    id: 'jackpot',
    order: 6,
    name: 'Jackpot',
    profit: 1_000,
    floors: 20,
    structure: 'Spire',
    glyph: '█',
    ink: '#6A3FA0',
    wash: ['#1D47A6', '#5B2E86'],
    line: 'The one answer worth the most. You found it.',
  },
};

/** Tier given to every listed answer that the author did not rank by hand. */
export const DEFAULT_TIER: ScoringTierId = 'veryrare';
export const JACKPOT_TIER: ScoringTierId = 'jackpot';

export function isTierId(v: unknown): v is TierId {
  return typeof v === 'string' && (TIER_IDS as readonly string[]).includes(v);
}
