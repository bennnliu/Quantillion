import { isFuzzyKey, isNear } from './fuzzy';
import { keySet } from './keys';
import type { MatchOutcome, PromptIndex } from './types';

export function matchAnswer(index: PromptIndex, text: string, opts: { allowFuzzy: boolean }): MatchOutcome {
  const keys = keySet(text, index.strip);
  for (const key of keys.all) {
    const answerId = index.exact.get(key);
    if (answerId !== undefined) return { kind: 'exact', answerId };
    const answerIds = index.ambiguous.get(key);
    if (answerIds) return { kind: 'ambiguous', answerIds: [...answerIds] };
  }

  if (!opts.allowFuzzy || !isFuzzyKey(keys.primary)) return { kind: 'unknown' };
  const typed = [keys.primary];
  if (keys.stripped !== null && isFuzzyKey(keys.stripped)) typed.push(keys.stripped);
  const near = new Set<string>();
  for (const entry of index.fuzzy) {
    if (typed.some((key) => isNear(key, entry.key))) near.add(entry.answerId);
  }
  const [answerId] = near;
  if (answerId === undefined) return { kind: 'unknown' };
  // The jackpot is never named, and neither is a choice between several answers.
  if (near.size > 1 || index.answers.get(answerId)?.tier === 'fattail') return { kind: 'close' };
  return { kind: 'suggest', answerId };
}
