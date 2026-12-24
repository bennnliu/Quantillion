import type { PromptData } from '@quantillion/shared';
import { isFuzzyKey, isNear } from './fuzzy';
import { keySet } from './keys';
import { normalize, tokenize } from './normalize';
import type { FuzzyEntry, IndexIssue, PromptIndex } from './types';

function addTo(map: Map<string, Set<string>>, key: string, answerId: string): void {
  const ids = map.get(key);
  if (ids) ids.add(answerId);
  else map.set(key, new Set([answerId]));
}

const tokenLists = (texts: string[]): string[][] => texts.map(tokenize).filter((tokens) => tokens.length > 0);

/** One warning per pair of answers, however many of their keys are close. */
function nearNeighbours(fuzzy: FuzzyEntry[]): IndexIssue[] {
  const issues: IndexIssue[] = [];
  const seen = new Set<string>();
  const byFirst = new Map<string, FuzzyEntry[]>();
  for (const entry of fuzzy) {
    const group = byFirst.get(entry.key[0]!) ?? [];
    for (const other of group) {
      if (other.answerId === entry.answerId || !isNear(other.key, entry.key)) continue;
      const pair = [other.answerId, entry.answerId].sort().join('|');
      if (seen.has(pair)) continue;
      seen.add(pair);
      issues.push({
        level: 'warn',
        code: 'NEAR_NEIGHBOURS',
        a: other.answerId,
        b: entry.answerId,
        keyA: other.key,
        keyB: entry.key,
      });
    }
    group.push(entry);
    byFirst.set(entry.key[0]!, group);
  }
  return issues;
}

/**
 * Builds the lookup index of one prompt. Always returns a usable index: on an ALIAS_COLLISION the answer
 * listed first keeps the key, and faulty ambiguous entries are left out.
 */
export function buildIndex(prompt: PromptData): { index: PromptIndex; issues: IndexIssue[] } {
  const issues: IndexIssue[] = [];
  const strip = { prefix: tokenLists(prompt.strip.prefix), suffix: tokenLists(prompt.strip.suffix) };
  const answers: PromptIndex['answers'] = new Map();
  const primary = new Map<string, Set<string>>();
  const derived = new Map<string, Set<string>>();
  const noFuzzy = new Set<string>();

  for (const { id, display, aliases, tier, fact, noFuzzy: exactOnly } of prompt.answers) {
    answers.set(id, fact === undefined ? { id, display, tier } : { id, display, tier, fact });
    if (exactOnly) noFuzzy.add(id);
    for (const alias of [display, ...aliases]) {
      const keys = keySet(alias, strip);
      if (keys.primary === '') {
        issues.push({ level: 'error', code: 'EMPTY_KEY', answer: id, alias });
        continue;
      }
      addTo(primary, keys.primary, id);
      for (const key of keys.all) if (key !== keys.primary) addTo(derived, key, id);
    }
  }

  const exact: PromptIndex['exact'] = new Map();
  const fuzzy: FuzzyEntry[] = [];
  for (const [key, ids] of primary) {
    const [owner] = ids;
    exact.set(key, owner!);
    if (ids.size > 1) issues.push({ level: 'error', code: 'ALIAS_COLLISION', key, answers: [...ids] });
    if (isFuzzyKey(key) && !noFuzzy.has(owner!)) fuzzy.push({ key, answerId: owner! });
  }

  const ambiguous: PromptIndex['ambiguous'] = new Map();
  for (const entry of prompt.ambiguous) {
    const key = normalize(entry.text);
    for (const answer of entry.answers) {
      if (!answers.has(answer)) {
        issues.push({ level: 'error', code: 'AMBIGUOUS_UNKNOWN_ANSWER', text: entry.text, answer });
      }
    }
    if (key === '') {
      issues.push({ level: 'error', code: 'EMPTY_KEY', answer: entry.answers[0] ?? '', alias: entry.text });
    } else if (primary.has(key)) {
      issues.push({ level: 'error', code: 'AMBIGUOUS_SHADOWS_EXACT', key });
    } else {
      const ids = new Set([...(ambiguous.get(key) ?? []), ...entry.answers.filter((id) => answers.has(id))]);
      if (ids.size > 1) ambiguous.set(key, [...ids]);
    }
  }

  for (const [key, ids] of derived) {
    // A primary key wins over a derived one, and so does an explicit "this is ambiguous" from the author.
    if (primary.has(key) || ambiguous.has(key)) continue;
    const [owner] = ids;
    if (ids.size > 1) issues.push({ level: 'warn', code: 'DERIVED_KEY_DROPPED', key, answers: [...ids] });
    else exact.set(key, owner!);
  }

  issues.push(...nearNeighbours(fuzzy));
  return { index: { promptId: prompt.id, answers, exact, ambiguous, fuzzy, strip }, issues };
}
