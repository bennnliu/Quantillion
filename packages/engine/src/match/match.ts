import { isFuzzyKey, isNear, isNearByWord, isNearLonger, isTypable } from './fuzzy';
import { type Reading, readings } from './keys';
import {
  byBeginnings,
  byInitials,
  peopleNamed,
  sameButSmallWords,
  sameButYear,
  sameEvent,
  splitAbbreviation,
  splitYears,
  surnameOf,
} from './loose';
import { tokenize } from './normalize';
import type { MatchOutcome, PromptIndex } from './types';
import { isCountryKey, isPlaceWord, LEGAL_FORMS } from './words';

/**
 * Finds the listed answer that a typed text names. Readings go from literal to loose (keys.ts); at each one a
 * listed name beats a listed name that itself had optional words removed. A key that two answers share ends the
 * search: a looser reading would lock in an answer the player may not have meant.
 */
export function matchAnswer(index: PromptIndex, text: string, opts: { allowFuzzy: boolean }): MatchOutcome {
  const typed = read(index, text);
  const found = lookUp(index, typed) ?? withAbbreviation(index, text);
  const person = index.people ? byPerson(index, text, found) : null;
  if (person && (person.kind === 'exact' || opts.allowFuzzy)) return person;
  if (found) return found;
  const event = withYear(index, text);
  if (event?.kind === 'exact') return event;
  if (!opts.allowFuzzy) return { kind: 'unknown' };
  const near = event ?? sameWords(index, typed, text) ?? suggestFor(index, typed, text);
  return near.kind === 'unknown' ? (inShort(index, typed) ?? near) : near;
}

/** An abbreviation that nobody listed: "EMH", "Geo Brownian Motion". What it stands for is a guess, so it is asked. */
function inShort(index: PromptIndex, typed: Reading[]): MatchOutcome | null {
  for (const find of [byInitials, byBeginnings])
    for (const { words } of typed) {
      const ids = find(index, words);
      if (ids.size > 0) return offer(index, ids);
    }
  return null;
}

/**
 * A surname with an initial or without the middle names. It counts where the bare surname would, because it says more:
 * "W. Buffett", "Carl Gauss". Otherwise it is asked. A text that is a listed name stays that, but not by its letters
 * alone: "T. Hales" is Thomas Hales and not Thales.
 */
function byPerson(index: PromptIndex, text: string, found: MatchOutcome | null): MatchOutcome | null {
  if (found && !/^\s*[a-z][.\s]/i.test(text)) return null;
  const people = peopleNamed(index, text);
  if (people.size === 0 || (found?.kind === 'exact' && people.has(found.answerId))) return null;
  const [answerId] = people;
  const bare = lookUp(index, read(index, surnameOf(text)!));
  if (people.size === 1 && bare?.kind === 'exact' && bare.answerId === answerId) return bare;
  return offer(index, people);
}

/** "Value at risk (VaR)": a listed name and its own abbreviation. Any other text in brackets changes the meaning. */
function withAbbreviation(index: PromptIndex, text: string): MatchOutcome | null {
  const split = splitAbbreviation(text);
  if (!split) return null;
  const [name, short] = [split.name, split.short].map((part) => lookUp(index, read(index, part)));
  if (name?.kind !== 'exact') return null;
  if (short?.kind === 'exact') return short.answerId === name.answerId ? name : null;
  return split.initials ? name : null;
}

/**
 * A listed name with a year before or after it: "Tulip mania of 1637". It counts when the answer has that year too.
 * Where answers are dated events, a name without a year, or a year off by one, is offered. Any other year means
 * another event: "Black Monday 1929" is not the one of 1987.
 */
function withYear(index: PromptIndex, text: string): MatchOutcome | null {
  const { words, years } = splitYears(tokenize(text));
  if (years.length === 0 || words.length === 0) return null;
  const same = sameEvent(index, words, years);
  if (same.size === 1) return { kind: 'exact', answerId: [...same][0]! };
  const found = lookUp(index, read(index, words.join(' ')));
  const has = (id: string) => years.every((year) => index.years.get(id)?.has(year));
  if (found?.kind === 'ambiguous') {
    const ids = found.answerIds.filter(has);
    return ids.length === 1 ? offer(index, new Set(ids)) : null;
  }
  if (found?.kind !== 'exact') return null;
  if (has(found.answerId)) return found;
  if (!index.dated) return null;
  const own = [...(index.years.get(found.answerId) ?? [])].map(Number);
  const close =
    (own.length === 0 && words.length > 1) || years.every((year) => own.some((y) => Math.abs(y - Number(year)) <= 1));
  return close ? offer(index, new Set([found.answerId])) : null;
}

/** The words of a listed name, but for a part that people leave out. Spelled right, so it is asked, never scored. */
function sameWords(index: PromptIndex, typed: Reading[], text: string): MatchOutcome | null {
  for (const { words } of typed) {
    const ids = sameButSmallWords(index, words);
    if (ids.size > 0) return offer(index, ids);
  }
  const events = sameButYear(index, tokenize(text));
  // Several events mean that the words are a kind of event ("bear market"), which names none of them.
  return events.size === 1 ? offer(index, events) : null;
}

/** Asks for the one answer, or which of several. The jackpot is never named. */
function offer(index: PromptIndex, ids: Set<string>): MatchOutcome {
  const jackpot = [...ids].some((id) => index.answers.get(id)?.tier === 'fattail');
  return ids.size === 1 || jackpot ? named(index, ids) : { kind: 'ambiguous', answerIds: [...ids] };
}

const read = (index: PromptIndex, text: string): Reading[] => readings(text, index.strip, 'typed', index.people);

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
