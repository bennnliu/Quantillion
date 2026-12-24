/**
 * How a text is read. One text has several readings, from the most literal to the loosest:
 *
 *   1. literal   the words as typed (case, accents, spacing, punctuation and a leading "the" never matter)
 *   2. folded    small grammar undone: a leading "a"/"an", a possessive "'s", a plural on the last word
 *   3. stripped  optional words of the prompt removed from the start or end ("bank of", "index", "Co., Ltd."),
 *                fewest words first; every stripped wording is folded in turn
 *
 * Listed names (build.ts) and typed text (match.ts) are read by the same rules, and the most literal meeting
 * point wins. So "Treasury notes" is the Treasury note before it is "Treasury", and "FTSE All-Share Index"
 * loses "index" before "all share index". What is left after folding or stripping must still name something:
 * see `namesNothing`.
 */
import { splitWords, stem, stemBareS, stemKeepingE, tokenize } from './normalize';
import type { PromptIndex } from './types';
import { COUNTRY_WORDS, isCountryKey, isGenericWord } from './words';

type Strip = PromptIndex['strip'];

/** One wording of a text: all of it, or what is left after removing optional words. */
export interface Reading {
  /** The words joined, nothing folded. */
  key: string;
  /** Keys after folding, without `key`. Closest first. */
  folded: string[];
  /** false when optional words of the prompt were removed. */
  whole: boolean;
}

const COUNTRY_SEQUENCES = COUNTRY_WORDS.map((phrase) => phrase.split(' '));

/** Strip entries as token sequences. The entry "{country}" stands for every country name and nationality. */
export function stripSequences(entries: string[]): string[][] {
  const lists = entries.flatMap((entry) => (entry.trim() === '{country}' ? COUNTRY_SEQUENCES : [tokenize(entry)]));
  return lists.filter((tokens) => tokens.length > 0);
}

const plain = (word: string): string => word.replace("'", '');
const withoutPossessive = (word: string): string => word.replace(/'s$/, '');

/** How many words can go from one side, removing one sequence after another ("Co., Ltd."). Always holds 0. */
function removable(words: string[], sequences: string[][], side: 'start' | 'end'): number[] {
  const counts = new Set([0]);
  for (const done of counts) {
    for (const seq of sequences) {
      const count = done + seq.length;
      // One word must be left.
      if (count >= words.length || counts.has(count)) continue;
      const offset = side === 'start' ? done : words.length - count;
      const fits = seq.every((token, i) => {
        const word = words[offset + i]!;
        // "Japan's CPI" has the prefix "japan".
        return plain(word) === token || withoutPossessive(word) === token;
      });
      if (fits) counts.add(count);
    }
  }
  return [...counts];
}

/** A leading "a"/"an" is an article, unless a row of single letters follows: those are initials (A E S). */
function dropArticle(words: string[]): string[] | null {
  const rest = words.slice(1);
  if ((words[0] !== 'a' && words[0] !== 'an') || rest.length === 0) return null;
  return rest.length > 1 && rest.every((word) => /^[a-z]$/.test(word)) ? null : rest;
}

/** All wordings of the words: none removed first, then by the number of words removed. */
function wordings(words: string[], strip: Strip): string[][] {
  const cuts: { from: number; to: number }[] = [];
  for (const from of removable(words, strip.prefix, 'start')) {
    for (const end of removable(words, strip.suffix, 'end')) {
      if (from + end < words.length) cuts.push({ from, to: words.length - end });
    }
  }
  if (cuts.length === 1) return [words];
  // Equal counts: the ending goes first, because the start carries more meaning ("short put option" is a short put).
  cuts.sort((a, b) => a.from - a.to - (b.from - b.to) || a.from - b.from);
  return cuts.map(({ from, to }) => words.slice(from, to));
}

/** All readings of a text, most literal first. Empty when it holds nothing matchable. */
export function readings(text: string, strip: Strip, source: 'listed' | 'typed'): Reading[] {
  const words = splitWords(text);
  if (words.length === 0) return [];
  const readAll = (list: string[]) =>
    wordings(list, strip)
      .filter((w) => source === 'typed' || w.length === list.length || !onlyOptional(w, strip))
      .map((w) => read(w, source, w.length === list.length));
  const all = readAll(words);
  const bare = dropArticle(words);
  if (!bare) return all;
  // "A Random Walk" is listed as "Random Walk" too, but "a star" (A*) is not listed as "star".
  if (source === 'listed') return bare.length > 1 ? [...all, ...readAll(bare)] : all;
  // Typed before a word, "a" is an article first ("a sin" is SIN, not ASIN); before one letter, part of a name first.
  const [whole, ...stripped] = all;
  const [bareWhole, ...bareStripped] = readAll(bare);
  const first = bare[0]!.length > 1 ? [bareWhole!, whole!] : [whole!, bareWhole!];
  return [...first, ...bareStripped, ...stripped];
}

/** Is every word of a listed name that is left one of the prompt's optional words ("capital" from Capital Fund)? */
const onlyOptional = (words: string[], strip: Strip): boolean =>
  words.every((word) => [strip.prefix, strip.suffix].some((list) => list.some((seq) => seq.includes(plain(word)))));

function read(words: string[], source: 'listed' | 'typed', whole: boolean): Reading {
  const key = words.map(plain).join('');
  const folded = new Set<string>();
  for (const tokens of [words.map(plain), words.map(withoutPossessive)]) {
    // The longer singular goes first: "cases" means "case" before it means "cas".
    const forms = [tokens, stemKeepingE(tokens), stem(tokens), source === 'typed' ? stemBareS(tokens) : null];
    for (const form of forms) if (form) folded.add(form.join(''));
    // Without the star when more words follow: "d lite" for D* Lite. A lone "a" is not A*.
    if (source === 'listed' && tokens.length > 1) folded.add(tokens.join('').replaceAll('*', ''));
  }
  folded.delete(key);
  return { key, folded: [...folded], whole };
}

/**
 * True when what is left of a listed name after folding or stripping is only a common word ("company" from
 * "company tax", "price" from "prices"), or a country that an alias mentions ("china" from "China stock exchange").
 * Alone, such a key would score for a player who named nothing. A display name that is a country plus an optional
 * word ("Jamaica Stock Exchange") may be shortened.
 */
export function namesNothing(key: string, isDisplay: boolean): boolean {
  return isGenericWord(key) || (!isDisplay && isCountryKey(key));
}

/** The keys of a typed text in lookup order, without repeats. */
export function candidateKeys(text: string, strip: Strip): string[] {
  return [...new Set(readings(text, strip, 'typed').flatMap((r) => [r.key, ...r.folded]))];
}
