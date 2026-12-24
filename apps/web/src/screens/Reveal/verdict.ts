import type { RoundResult } from '@quantillion/shared';
import { revealMs } from '../../art';
import { T } from '../../art/timeline';

/** Moments of the verdict, ms from the first frame. They follow the drawing (art/timeline.ts). */
export interface Beats {
  /** The figure climbs and the stroke is pulled as the tier is named. Before that nothing gives the score away. */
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
  if (tier === 'none') return { countA: 0, countB: 0, name: 60, line: 120, notes: 160, next: 200, end };
  if (tier === 'fattail') {
    return { countA: T.ftCountA, countB: T.ftCountB, name: T.ftNameA, line: T.ftNameA, notes: 2350, next: 2450, end };
  }
  return { countA: T.countA, countB: T.countB, name: T.nameA, line: T.nameA, notes: 1530, next: 1560, end };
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

/** Slows a little toward the top. */
export const climb = (x: number) => 1 - (1 - x) ** 1.35;
