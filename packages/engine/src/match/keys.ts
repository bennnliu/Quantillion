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
 * see `needsItsWords` and `namesNothing`.
 */
import { splitWords, stem, stemBareS, stemIrregular, stemKeepingE, tokenize } from './normalize';
import type { PromptIndex } from './types';
import { COUNTRY_WORDS, isCountryKey, isGenericWord, LEGAL_FORMS, TITLES } from './words';

type Strip = PromptIndex['strip'];

/** One wording of a text: all of it, or what is left after removing optional words. */
export interface Reading {
  /** The words of this wording. */
  words: string[];
  /** The words joined, nothing folded. */
  key: string;
  /** Keys after folding, without `key`. Closest first. */
  folded: string[];
  /** false when optional words of the prompt were removed. */
  whole: boolean;
  /** What is left is too little to be a name of its own. See `needsItsWords`. */
  hollow: boolean;
  /** The optional words that were removed, in one spelling ("corporation" is "corp"). */
  dropped: string[];
}

/** What an entry in braces in a prompt's strip list stands for. */
export const PLACEHOLDERS: Readonly<Record<string, string[][]>> = {
  '{country}': COUNTRY_WORDS.map((phrase) => phrase.split(' ')),
  '{legal}': LEGAL_FORMS.map((phrase) => phrase.split(' ')),
  '{title}': TITLES.map((title) => [title]),
};

/** Strip entries as token sequences, with the placeholders filled in. */
export function stripSequences(entries: string[]): string[][] {
  const lists = entries.flatMap((entry) => PLACEHOLDERS[entry.trim()] ?? [tokenize(entry)]);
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

interface Wording {
  words: string[];
  dropped: string[];
}

/** All wordings of the words: none removed first, then by the number of words removed. */
function wordings(words: string[], strip: Strip): Wording[] {
  const cuts: { from: number; to: number }[] = [];
  for (const from of removable(words, strip.prefix, 'start')) {
    for (const end of removable(words, strip.suffix, 'end')) {
      if (from + end < words.length) cuts.push({ from, to: words.length - end });
    }
  }
  if (cuts.length === 1) return [{ words, dropped: [] }];
  // Equal counts: the ending goes first, because the start carries more meaning ("short put option" is a short put).
  cuts.sort((a, b) => a.from - a.to - (b.from - b.to) || a.from - b.from);
  return cuts.map(({ from, to }) => ({
    words: words.slice(from, to),
    dropped: [...words.slice(0, from), ...words.slice(to)].map(oneSpelling),
  }));
}

/**
 * All readings of a text, most literal first. Empty when it holds nothing matchable. In a prompt about people an "a" is
 * an initial and never an article: "A. Keynes" is not Keynes.
 */
export function readings(text: string, strip: Strip, source: 'listed' | 'typed', people = false): Reading[] {
  const words = splitWords(text);
  if (words.length === 0) return [];
  const readAll = (list: string[]) =>
    wordings(list, strip)
      .filter((w) => source === 'typed' || w.dropped.length === 0 || !onlyOptional(w.words, strip))
      .map((w) => read(w, source));
  const all = readAll(words);
  const bare = people ? null : dropArticle(words);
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

const SPELLINGS: Record<string, string> = {
  corporation: 'corp',
  company: 'co',
  incorporated: 'inc',
  limited: 'ltd',
  taxes: 'tax',
};
/** Optional words that say the same: Power Corp is Power Corporation, "tax" is "taxes". */
const oneSpelling = (word: string): string => {
  const bare = withoutPossessive(word);
  return SPELLINGS[bare] ?? (bare.length > 3 ? stem([bare])[0]! : bare);
};

function read({ words, dropped }: Wording, source: 'listed' | 'typed'): Reading {
  const folded = new Set<string>();
  const bare = words.map(plain);
  // Without a possessive both ways of reading it are the same.
  const key = bare.join('');
  const ways = words.some((word) => word.includes("'")) ? [bare, words.map(withoutPossessive)] : [bare];
  for (const tokens of ways) {
    // The longer singular goes first: "cases" means "case" before it means "cas".
    // The singular of a listed word is another word ("Citizens" is not "citizen", "Jobs" is not "job"), so it has to
    // be written if it counts. Players may always type a plural.
    const forms =
      source === 'typed'
        ? [tokens, stemKeepingE(tokens), stem(tokens), stemBareS(tokens), stemIrregular(tokens)]
        : tokens.length > 1
          ? [tokens, stemKeepingE(tokens), stem(tokens)]
          : [tokens];
    for (const form of forms) if (form) folded.add(form.join(''));
    // Without the star when more words follow: "d lite" for D* Lite. A lone "a" is not A*.
    if (source === 'listed' && tokens.length > 1) folded.add(tokens.join('').replaceAll('*', ''));
  }
  folded.delete(key);
  const whole = dropped.length === 0;
  return { words: bare, key, folded: [...folded], whole, hollow: !whole && needsItsWords(bare), dropped };
}

/**
 * Is the rest of a shortened listed name too little to score alone? One word always is: "power" from Power
 * Corporation, "nepal" from Nepal Stock Exchange and "hotel" from "hotel tax" name nothing, and no list of common
 * words could be complete. So a bare word counts only where the author wrote it as a display or alias. Longer
 * rests are names ("silicon valley") unless every word is a country or a common word ("stock market").
 * Such a rest still counts for a text that lost the same optional words: "Power Corp", "Nepal exchange".
 */
function needsItsWords(words: string[]): boolean {
  const key = words.join('');
  return words.length === 1 || namesNothing(key) || words.every((w) => isGenericWord(w) || isCountryKey(w));
}

/** A plural, possessive or article undone may not turn a listed name into a common word or a country. */
export function namesNothing(key: string): boolean {
  return isGenericWord(key) || isCountryKey(key);
}

/** The keys of a typed text in lookup order, without repeats. */
export function candidateKeys(text: string, strip: Strip): string[] {
  return [...new Set(readings(text, strip, 'typed').flatMap((r) => [r.key, ...r.folded]))];
}
