import { isFuzzyKey, isNear, isNearLonger, isTypable } from './fuzzy';
import { type Reading, readings } from './keys';
import { tokenize } from './normalize';
import type { MatchOutcome, PromptIndex } from './types';
import { isPlaceWord } from './words';

/**
 * Finds the listed answer that a typed text names. Readings go from literal to loose (keys.ts); at each one a
 * listed name beats a listed name that itself had optional words removed. A key that two answers share ends the
 * search: a looser reading would lock in an answer the player may not have meant.
 */
export function matchAnswer(index: PromptIndex, text: string, opts: { allowFuzzy: boolean }): MatchOutcome {
  const typed = readings(text, index.strip, 'typed');
  return lookUp(index, typed) ?? (opts.allowFuzzy ? suggestFor(index, typed, text) : { kind: 'unknown' });
}

/** null when nothing is listed under any reading, or when the text could mean several answers. */
function lookUp(index: PromptIndex, typed: Reading[]): MatchOutcome | null {
  for (const reading of typed) {
    const keys = [reading.key, ...reading.folded];
    for (const map of [index.exact, index.shortened]) {
      for (const key of keys) {
        const answerId =
          map.get(key) ?? (map === index.shortened && !reading.whole ? index.needsContext.get(key) : undefined);
        if (answerId !== undefined) return { kind: 'exact', answerId };
        const answerIds = index.ambiguous.get(key);
        if (answerIds) return { kind: 'ambiguous', answerIds: [...answerIds] };
        if (map === index.shortened && index.contested.has(key)) return null;
      }
    }
  }
  return null;
}

/**
 * Typo tolerance: the most literal reading that is near a listed name decides. A place in the text is taken as
 * spelled on purpose, so "Central bank of Panama" is not a misspelled "Central bank of Canada".
 */
function suggestFor(index: PromptIndex, typed: Reading[], text: string): MatchOutcome {
  const keys = typed.map((r) => r.key).filter(isTypable);
  // The text itself has to be fit for it: a digit or an everyday word is not rescued by removing words.
  if (keys.length === 0 || keys[0] !== typed[0]!.key) return { kind: 'unknown' };
  const places = tokenize(text).filter(isPlaceWord);
  const near = (key: string, test: typeof isNear) =>
    new Set(
      index.fuzzy
        .filter((entry) => test(key, entry.key) && places.every((place) => entry.key.includes(place)))
        .map((entry) => entry.answerId),
    );
  const questions = [...index.ambiguous.keys()].filter(isFuzzyKey);
  for (const key of keys) {
    // "dolar" is a slip for "dollar", which asks a question, so no single answer can be offered.
    if (questions.some((question) => isNear(key, question))) return { kind: 'close' };
    const ids = near(key, isNear);
    if (ids.size > 0) return named(index, ids);
  }
  for (const key of keys) {
    const ids = near(key, isNearLonger);
    // Two edits in eight letters is a stretch, so it only counts when it can mean one answer.
    if (ids.size === 1) return named(index, ids);
  }
  return { kind: 'unknown' };
}

/** The jackpot is never named, and neither is a choice between several answers. */
function named(index: PromptIndex, ids: Set<string>): MatchOutcome {
  const [answerId] = ids;
  if (ids.size > 1 || index.answers.get(answerId!)?.tier === 'jackpot') return { kind: 'close' };
  return { kind: 'suggest', answerId: answerId! };
}
