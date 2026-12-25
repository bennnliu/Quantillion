import type { PromptData } from '@quantillion/shared';
import { isFuzzyKey, isNear } from './fuzzy';
import { namesNothing, readings, stripSequences } from './keys';
import { splitYears } from './loose';
import { normalize, spellOut, tokenize } from './normalize';
import type { FuzzyEntry, IndexIssue, ListedName, PromptIndex } from './types';

/** From one answer in ten with a year on, a prompt is about dated events. */
const DATED_SHARE = 10;

function addTo(map: Map<string, Set<string>>, key: string, answerId: string): void {
  const ids = map.get(key);
  if (ids) ids.add(answerId);
  else map.set(key, new Set([answerId]));
}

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
 * Builds the lookup index of one prompt. Every display and alias is filed under its literal key (`exact`), its
 * folded keys (`exact`, unless another name is literally that) and the keys left after removing optional words
 * (`shortened`, or `needsContext` when the rest says too little). Umlauts written out (Goedel) are folded keys too.
 * A folded or shortened key that two answers share is `contested` and matches neither.
 * Always returns a usable index: on an ALIAS_COLLISION the answer listed first keeps the key, and faulty
 * ambiguous entries are left out.
 */
export function buildIndex(
  prompt: PromptData,
  /** Whether to look for names a typo apart: slow on a long list, and of use to authors only. */
  { neighbours = true }: { neighbours?: boolean } = {},
): { index: PromptIndex; issues: IndexIssue[] } {
  const issues: IndexIssue[] = [];
  const strip = { prefix: stripSequences(prompt.strip.prefix), suffix: stripSequences(prompt.strip.suffix) };
  const answers: PromptIndex['answers'] = new Map();
  const literal = new Map<string, Set<string>>();
  const folded = new Map<string, Set<string>>();
  const cut = new Map<string, Set<string>>();
  const hollow = new Map<string, Set<string>>();
  /** hollow key -> the optional words that listed names lost to get there */
  const context = new Map<string, Set<string>>();
  const noFuzzy = new Set<string>();
  /** literal key -> its words, as the first author spaced them */
  const wordsOf = new Map<string, string[]>();
  /** name -> its words. Splitting is the slow part, and every name is needed twice. */
  const split = new Map<string, string[]>();
  const wordsIn = (name: string): string[] => {
    const words = split.get(name) ?? tokenize(name);
    split.set(name, words);
    return words;
  };

  for (const { id, display, aliases, tier, fact, noFuzzy: exactOnly } of prompt.answers) {
    answers.set(id, fact === undefined ? { id, display, tier } : { id, display, tier, fact });
    if (exactOnly) noFuzzy.add(id);
    const names = [display, ...aliases];
    for (const [i, name] of [...names, ...names.map(spellOut)].entries()) {
      if (name === null) continue;
      const all = readings(name, strip, 'listed');
      if (all.length === 0) {
        issues.push({ level: 'error', code: 'EMPTY_KEY', answer: id, alias: name });
        continue;
      }
      const primary = all[0]!.key;
      addTo(i < names.length ? literal : folded, primary, id);
      if (i < names.length && !wordsOf.has(primary)) wordsOf.set(primary, wordsIn(name));
      for (const reading of all) {
        for (const key of [reading.key, ...reading.folded]) {
          if (key === primary) continue;
          if (reading.hollow) {
            addTo(hollow, key, id);
            for (const word of reading.dropped) addTo(context, key, word);
          } else if (!namesNothing(key)) addTo(reading.whole ? folded : cut, key, id);
        }
      }
    }
  }

  const exact: PromptIndex['exact'] = new Map();
  const fuzzy: FuzzyEntry[] = [];
  for (const [key, ids] of literal) {
    const [owner] = ids;
    exact.set(key, owner!);
    if (ids.size > 1) issues.push({ level: 'error', code: 'ALIAS_COLLISION', key, answers: [...ids] });
    if (isFuzzyKey(key) && !noFuzzy.has(owner!)) fuzzy.push({ key, words: wordsOf.get(key)!, answerId: owner! });
  }

  const ambiguous: PromptIndex['ambiguous'] = new Map();
  for (const entry of prompt.ambiguous) {
    const key = normalize(entry.text);
    const spelled = spellOut(entry.text);
    for (const answer of entry.answers) {
      if (!answers.has(answer)) {
        issues.push({ level: 'error', code: 'AMBIGUOUS_UNKNOWN_ANSWER', text: entry.text, answer });
      }
    }
    if (key === '') {
      issues.push({ level: 'error', code: 'EMPTY_KEY', answer: entry.answers[0] ?? '', alias: entry.text });
    } else if (literal.has(key)) {
      issues.push({ level: 'error', code: 'AMBIGUOUS_SHADOWS_EXACT', key });
    } else {
      const ids = new Set([...(ambiguous.get(key) ?? []), ...entry.answers.filter((id) => answers.has(id))]);
      if (ids.size < 2 && entry.answers.length > 0) continue;
      ambiguous.set(key, [...ids]);
      const second = spelled === null ? key : normalize(spelled);
      if (!literal.has(second)) ambiguous.set(second, [...ids]);
    }
  }

  const shortened: PromptIndex['shortened'] = new Map();
  const needsContext: PromptIndex['needsContext'] = new Map();
  const contested: PromptIndex['contested'] = new Set();
  for (const from of [folded, cut, hollow]) {
    for (const [key, ids] of from) {
      // The more literal use of a key wins, and so does an explicit "this is ambiguous" from the author.
      if (exact.has(key) || shortened.has(key) || contested.has(key) || ambiguous.has(key)) continue;
      const [owner] = ids;
      if (ids.size === 1) {
        if (from === hollow) needsContext.set(key, { answerId: owner!, dropped: context.get(key)! });
        else (from === folded ? exact : shortened).set(key, owner!);
        continue;
      }
      contested.add(key);
      issues.push({ level: 'warn', code: 'DERIVED_KEY_DROPPED', key, answers: [...ids] });
    }
  }

  const names: ListedName[] = [];
  const years: PromptIndex['years'] = new Map();
  for (const { id, display, aliases, noFuzzy: exactOnly } of prompt.answers) {
    for (const name of [display, ...aliases]) {
      const listed = splitYears(wordsIn(name));
      names.push({ answerId: id, ...listed, noFuzzy: exactOnly === true, the: /^the\s/i.test(name) });
      for (const year of listed.years) addTo(years, id, year);
    }
  }
  for (const entry of prompt.ambiguous) {
    const { words, years: asked } = splitYears(tokenize(entry.text));
    if (words.length === 0) for (const year of asked) for (const id of entry.answers) addTo(years, id, year);
  }

  if (neighbours) issues.push(...nearNeighbours(fuzzy));
  return {
    index: {
      promptId: prompt.id,
      answers,
      exact,
      shortened,
      needsContext,
      contested,
      ambiguous,
      fuzzy,
      strip,
      names,
      years,
      dated: years.size * DATED_SHARE > answers.size,
      people: prompt.strip.prefix.some((entry) => entry.trim() === '{title}'),
    },
    issues,
  };
}
