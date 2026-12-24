import type { RoundResult } from '@quantillion/shared';
import { revealMs } from '../../art';
import { T } from '../../art/timeline';

/** Moments of the verdict, ms from the first frame. They follow the drawing (art/timeline.ts). */
export interface Beats {
  /** The figure climbs and the stroke is pulled while the storeys fill, and stop just before the tier is named. */
  countA: number;
  countB: number;
  /** Tier name and colour. */
  name: number;
  line: number;
  /** Alias, counts, and the jackpot's fact. */
  notes: number;
  next: number;
  end: number;
}

export function beatsOf(tier: RoundResult['tier']): Beats {
  const end = revealMs(tier);
  if (tier === 'miss') return { countA: 0, countB: 0, name: 60, line: 120, notes: 160, next: 200, end };
  if (tier === 'jackpot') {
    return { countA: T.washA, countB: T.washB, name: T.jackpotNameA, line: 2250, notes: 2350, next: 2450, end };
  }
  return { countA: T.washA, countB: T.washB, name: T.nameA, line: 1470, notes: 1530, next: 1560, end };
}

/** Letters, digits and the signs that tell C from C++ and C#. */
const fold = (s: string) =>
  s
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#]/gu, '');

/** What the player typed, when it is another name for the answer that scored. */
export function aliasOf({ typed, answer }: RoundResult): string | null {
  const text = typed?.trim();
  return text && answer && fold(text) !== fold(answer.display) ? text : null;
}

/** Slows a little toward the top, like the rising wash, so the score is not known before the roof is. */
export const climb = (x: number) => 1 - (1 - x) ** 1.35;
