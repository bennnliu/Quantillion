import { MAX_PROFIT } from './constants';

export const RANK_IDS = ['hugger', 'picker', 'contrarian', 'hunter', 'arbitrageur', 'quantillionaire'] as const;
export type RankId = (typeof RANK_IDS)[number];

export interface RankDef {
  id: RankId;
  name: string;
  /** Inclusive lower bound of total profit. */
  min: number;
  /** Inclusive upper bound of total profit. */
  max: number;
  line: string;
}

export const RANKS: readonly RankDef[] = [
  { id: 'hugger', name: 'Index Hugger', min: 0, max: 1_499, line: 'You bought what everyone bought.' },
  { id: 'picker', name: 'Stock Picker', min: 1_500, max: 2_799, line: 'A few names of your own.' },
  { id: 'contrarian', name: 'Contrarian', min: 2_800, max: 3_999, line: 'You rarely took the easy answer.' },
  { id: 'hunter', name: 'Alpha Hunter', min: 4_000, max: 5_199, line: 'You went where the crowd was not.' },
  { id: 'arbitrageur', name: 'Arbitrageur', min: 5_200, max: 6_299, line: 'You found what the market missed.' },
  {
    id: 'quantillionaire',
    name: 'Quantillionaire',
    min: 6_300,
    max: MAX_PROFIT,
    line: 'A skyline almost nobody else could draw.',
  },
];

export function rankFor(total: number): RankDef {
  const t = Math.max(0, Math.min(MAX_PROFIT, Math.floor(total)));
  for (let i = RANKS.length - 1; i >= 0; i--) {
    const r = RANKS[i]!;
    if (t >= r.min) return r;
  }
  return RANKS[0]!;
}
