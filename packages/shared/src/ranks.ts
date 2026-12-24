import { MAX_BPS } from './constants';

export const RANK_IDS = ['hugger', 'picker', 'contrarian', 'hunter', 'arbitrageur', 'quantillionaire'] as const;
export type RankId = (typeof RANK_IDS)[number];

export interface RankDef {
  id: RankId;
  name: string;
  /** Inclusive lower bound of total bps. */
  min: number;
  /** Inclusive upper bound of total bps. */
  max: number;
  line: string;
}

export const RANKS: readonly RankDef[] = [
  { id: 'hugger',          name: 'Index Hugger',    min: 0,   max: 149,     line: 'You bought what everyone bought.' },
  { id: 'picker',          name: 'Stock Picker',    min: 150, max: 279,     line: 'A few names of your own.' },
  { id: 'contrarian',      name: 'Contrarian',      min: 280, max: 399,     line: 'Reliably off the consensus.' },
  { id: 'hunter',          name: 'Alpha Hunter',    min: 400, max: 519,     line: 'You went where the crowd was not.' },
  { id: 'arbitrageur',     name: 'Arbitrageur',     min: 520, max: 629,     line: 'You found what the market missed.' },
  { id: 'quantillionaire', name: 'Quantillionaire', min: 630, max: MAX_BPS, line: 'A skyline almost nobody else could draw.' },
];

export function rankFor(total: number): RankDef {
  const t = Math.max(0, Math.min(MAX_BPS, Math.floor(total)));
  for (let i = RANKS.length - 1; i >= 0; i--) {
    const r = RANKS[i]!;
    if (t >= r.min) return r;
  }
  return RANKS[0]!;
}
