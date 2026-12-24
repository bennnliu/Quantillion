import type { ScoringTierId, SheetAnswer } from '@quantillion/shared';
import { isBlank } from '../../state/blank';

/** Case, accents and punctuation do not matter when looking something up. */
export function searchKey(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#]+/gu, ' ')
    .trim();
}

export interface IndexedAnswer {
  answer: SheetAnswer;
  key: string;
}

/** Search keys are made once per sheet. The player's own answer leads, or it could sit a thousand rows down. */
export function indexAnswers(answers: readonly SheetAnswer[]): IndexedAnswer[] {
  const all = answers.map((answer) => ({ answer, key: searchKey(answer.display) }));
  return [...all.filter((a) => a.answer.yours), ...all.filter((a) => !a.answer.yours)];
}

export function filterAnswers(
  index: readonly IndexedAnswer[],
  query: string,
  tier: ScoringTierId | null,
): SheetAnswer[] {
  const key = searchKey(query);
  // Only punctuation: nothing can match, unlike an empty box, which matches everything.
  if (!key && !isBlank(query)) return [];
  return index
    .filter((a) => (tier === null || a.answer.tier === tier) && (!key || a.key.includes(key)))
    .map((a) => a.answer);
}
