/** Real player figures (answer tallies, score histogram), cached for a few seconds. */
import { type PromptTallies, type ScoreHistogram, TALLY_MIN_SAMPLE } from '@quantillion/shared';
import type { AppDeps } from '../app';

const CACHE_MS = 15_000;

export interface Figures {
  /** null below TALLY_MIN_SAMPLE players, and when the figures cannot be read. */
  tallies(promptId: string): Promise<PromptTallies | null>;
  /** null when it cannot be read. */
  histogram(dayId: string): Promise<ScoreHistogram | null>;
}

export function createFigures({ store, now, log }: AppDeps): Figures {
  const tallies = cached((promptId) => store.getTallies(promptId));
  const histogram = cached((dayId) => store.getHistogram(dayId));

  /** Simultaneous callers share one read. A failure is logged, not cached: figures must never fail a request. */
  function cached<T>(read: (key: string) => Promise<T>): (key: string) => Promise<T | null> {
    const entries = new Map<string, { at: number; value: Promise<T | null> }>();
    return (key) => {
      const at = now();
      const hit = entries.get(key);
      if (hit && at >= hit.at && at < hit.at + CACHE_MS) return hit.value;
      const entry = {
        at,
        value: read(key).catch((error: unknown) => {
          if (entries.get(key) === entry) entries.delete(key);
          log({ evt: 'figures_failed', key, error: error instanceof Error ? error.name : 'unknown' });
          return null;
        }),
      };
      entries.set(key, entry);
      return entry.value;
    };
  }

  return {
    async tallies(promptId) {
      const value = await tallies(promptId);
      return value && value.total >= TALLY_MIN_SAMPLE ? value : null;
    },
    histogram,
  };
}
