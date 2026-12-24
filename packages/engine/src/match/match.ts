import { isFuzzyKey, isNear, isNearByWord, isNearLonger, isTypable } from './fuzzy';
import { type Reading, readings } from './keys';
import { tokenize } from './normalize';
import type { MatchOutcome, PromptIndex } from './types';
import { isCountryKey, isPlaceWord, LEGAL_FORMS } from './words';

/**
 * Finds the listed answer that a typed text names. Readings go from literal to loose (keys.ts); at each one a
 * listed name beats a listed name that itself had optional words removed. A key that two answers share ends the
 * search: a looser reading would lock in an answer the player may not have meant.
 */
export function matchAnswer(index: PromptIndex, text: string, opts: { allowFuzzy: boolean }): MatchOutcome {
  const typed = readings(text, index.strip, 'typed');
  return lookUp(index, typed) ?? (opts.allowFuzzy ? suggestFor(index, typed, text) : { kind: 'unknown' });
}

/** Words any firm may carry. They say nothing about what kind of thing in a country is meant ("UK Group"). */
const FIRM_WORDS = new Set([...LEGAL_FORMS, 'group', 'holding', 'financial']);

/**
 * The answer whose listed name leaves only `key` when it loses the optional words that the typed text lost. With a
 * country, any word of the prompt's kind will do: "Canada bourse" for the Canada Stock Exchange.
 */
function inContext(index: PromptIndex, key: string, { whole, dropped }: Reading): string | undefined {
  const entry = whole ? undefined : index.needsContext.get(key);
  if (!entry) return undefined;
  const shared = dropped.some((word) => entry.dropped.has(word));
  return shared || (isCountryKey(key) && dropped.some((word) => !FIRM_WORDS.has(word))) ? entry.answerId : undefined;
}

/** null when nothing is listed under any reading, or when the text could mean several answers. */
function lookUp(index: PromptIndex, typed: Reading[]): MatchOutcome | null {
  for (const reading of typed) {
    const keys = [reading.key, ...reading.folded];
    for (const map of [index.exact, index.shortened]) {
      for (const key of keys) {
        const answerId = map.get(key) ?? (map === index.shortened ? inContext(index, key, reading) : undefined);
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
  const usable = typed.filter((r) => isTypable(r.key, r.words));
  // The text itself has to be fit for it: a digit or an everyday word is not rescued by removing words.
  if (usable.length === 0 || usable[0] !== typed[0]) return { kind: 'unknown' };
  const places = tokenize(text).filter(isPlaceWord);
  const near = ({ key, words }: Reading, test: typeof isNear) =>
    new Set(
      index.fuzzy
        .filter((entry) => test(key, entry.key) && isNearByWord(words, entry.words))
        .filter((entry) => places.every((place) => entry.key.includes(place)))
        .map((entry) => entry.answerId),
    );
  const questions = [...index.ambiguous].filter(([key, ids]) => ids.length > 0 && isFuzzyKey(key)).map(([key]) => key);
  for (const reading of usable) {
    // "dolar" is a slip for "dollar", which asks a question, so no single answer can be offered.
    if (questions.some((question) => isNear(reading.key, question))) return { kind: 'close' };
    const ids = near(reading, isNear);
    if (ids.size > 0) return named(index, ids);
  }
  for (const reading of usable) {
    const ids = near(reading, isNearLonger);
    // Two edits in eight letters is a stretch, so it only counts when it can mean one answer.
    if (ids.size === 1) return named(index, ids);
  }
  return { kind: 'unknown' };
}

/** The jackpot is never named, and neither is a choice between several answers. */
function named(index: PromptIndex, ids: Set<string>): MatchOutcome {
  const [answerId] = ids;
  if (ids.size > 1 || index.answers.get(answerId!)?.tier === 'fattail') return { kind: 'close' };
  return { kind: 'suggest', answerId: answerId! };
}
