import { type Percentile, type RunSnapshot, TIERS } from '@quantillion/shared';
import type { SkylineTower } from '../art/types';
import type { GameState } from './machine';

/** The seven plots for Skyline. A round being played is 'active'; a resolved one is 'built'. */
export function skylineTowers(state: GameState): SkylineTower[] {
  const playing = state.phase === 'countdown' || state.phase === 'answering' || state.phase === 'closing';
  return Array.from({ length: state.config.rounds }, (_, index): SkylineTower => {
    const result = state.run?.rounds[index]?.result;
    if (result) {
      return {
        index,
        state: 'built',
        tier: result.tier,
        seed: result.seed,
        caption: result.answer?.display ?? TIERS.none.name,
      };
    }
    return { index, state: playing && index === state.round ? 'active' : 'empty' };
  });
}

/** Skyline's revealIndex: the tower being built now, or null. */
export function revealIndex(state: GameState): number | null {
  return state.phase === 'reveal' && state.animating ? state.round : null;
}

/** Mean profit of the resolved rounds, or null before the first one. */
export function averageProfit(run: RunSnapshot | null): number | null {
  const done = run?.rounds.flatMap((r) => (r.result ? [r.result.profit] : [])) ?? [];
  return done.length ? done.reduce((a, b) => a + b, 0) / done.length : null;
}

/** p in "Higher than {p}% of {sample} players today." */
export function percentHigherThan({ below, sample }: Percentile): number {
  return sample > 0 ? Math.floor((100 * below) / sample) : 0;
}

/** 3_723_000 -> "01:02:03". Negative values read as zero. */
export function formatHms(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':');
}
