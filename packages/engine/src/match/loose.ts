/**
 * Readings that leave out or add something no typo could: a small word, a year, a middle name. They find names whose
 * remaining words are all spelled right. match.ts decides whether that scores or only asks "Did you mean".
 */
import { stem, tokenize } from './normalize';
import type { ListedName, PromptIndex } from './types';
import { isSmallWord, TITLES } from './words';

/** 1500 to 2099. Names such as Russell 2000 have one too, so a year means a date only where `index.dated` says so. */
const isYear = (word: string): boolean => /^(?:1[5-9]|20)[0-9]{2}$/.test(word);

/** The words without the years at either end, and without a word that only tied a year to them ("of 1720"). */
export function splitYears(text: string[]): { words: string[]; years: string[] } {
  let from = 0;
  let to = text.length;
  while (from < to && isYear(text[from]!)) from++;
  const tail = to;
  while (to > from && isYear(text[to - 1]!)) to--;
  const years = [...text.slice(0, from), ...text.slice(to)];
  while (to < tail && to > from && isSmallWord(text[to - 1]!)) to--;
  return { words: text.slice(from, to), years };
}

const ids = (names: ListedName[]): Set<string> => new Set(names.map((name) => name.answerId));
const content = (words: string[]): string[] => words.filter((word) => !isSmallWord(word));
const sameList = (a: string[], b: string[]): boolean => a.length === b.length && a.every((word, i) => word === b[i]);

/** The answers with a name of these words and these years, whatever the order: "1907 panic". */
export function sameEvent(index: PromptIndex, words: string[], years: string[]): Set<string> {
  const own = content(words);
  return ids(
    index.names.filter(
      (name) => sameList(content(name.words), own) && sameList([...name.years].sort(), [...years].sort()),
    ),
  );
}

/** The answers with a name of these words that the author wrote with a year: "Russian financial crisis". */
export function sameButYear(index: PromptIndex, words: string[]): Set<string> {
  const own = content(words);
  if (!index.dated || own.length < 2 || !sameEnds(own, words)) return new Set();
  return ids(
    index.names.filter((name) => name.years.length > 0 && !name.noFuzzy && sameList(content(name.words), own)),
  );
}

const ABBREVIATIONS: Record<string, string> = {
  st: 'street',
  fed: 'federal',
  intl: 'international',
  natl: 'national',
  govt: 'government',
};
const inFull = (words: string[]): string[] => stem(words.map((word) => ABBREVIATIONS[word] ?? word));

/** Is `some` all of `all` but for small words, in the same order? */
function onlySmallWordsLess(some: string[], all: string[]): boolean {
  let at = 0;
  for (const word of all) {
    if (word === some[at]) at++;
    else if (!isSmallWord(word)) return false;
  }
  return at === some.length;
}

/** "Royal Bank of" is a name that breaks off, not "Royal Bank" with a word too many. */
const sameEnds = (a: string[], b: string[]): boolean => a[0] === b[0] && a.at(-1) === b.at(-1);

/**
 * The answers whose name has only small words more, or only small words less: "Bank England", "hull and white". One
 * small word for another is a different thing ("in the money", "at the money"), and so is one word that is left.
 */
export function sameButSmallWords(index: PromptIndex, typed: string[]): Set<string> {
  const words = inFull(typed);
  if (content(words).length < 2) return new Set();
  return ids(
    index.names.filter((name) => {
      if (name.noFuzzy || name.years.length > 0) return false;
      const listed = inFull(name.words);
      return onlySmallWordsLess(words, listed) || (sameEnds(words, listed) && onlySmallWordsLess(listed, words));
    }),
  );
}

const GENERATIONS = new Set(['jr', 'sr', 'ii', 'iii', 'iv']);

interface PersonName {
  given: string[];
  surname: string;
  generation: string | undefined;
}

function personName(words: string[]): PersonName | null {
  const untitled = words.filter((word, i) => i > 0 || !TITLES.includes(word));
  const generation = GENERATIONS.has(untitled.at(-1)!) ? untitled.pop() : undefined;
  const surname = untitled.pop();
  return surname === undefined || surname.length < 2 || untitled.length === 0
    ? null
    : { given: untitled, surname, generation };
}

/** The first name or its initial, then none, some or all of the others in order. "cf" is C. F. */
function fitsGiven(typed: string[], listed: string[]): boolean {
  const parts = typed.flatMap((word) => (word.length <= 3 && !listed.includes(word) ? [...word] : [word]));
  let at = 0;
  return parts.every((part, i) => {
    const found = listed.findIndex(
      (name, j) => j >= at && (i > 0 || j === 0) && (part === name || (part.length === 1 && name.startsWith(part))),
    );
    at = found + 1;
    return found >= 0;
  });
}

/** The last word of a name with at least one given name or initial. */
export const surnameOf = (text: string): string | undefined => personName(tokenize(text))?.surname;

/**
 * The people with this surname whose given names fit: "C. F. Gauss", "Carl Gauss", "John Neumann". Another first name
 * or a "Jr" that the listed name does not have is another person.
 */
export function peopleNamed(index: PromptIndex, text: string): Set<string> {
  const typed = personName(tokenize(text));
  if (!typed) return new Set();
  return ids(
    index.names.filter((name) => {
      const listed = personName(name.words);
      return (
        listed?.surname === typed.surname &&
        (typed.generation === undefined || typed.generation === listed.generation) &&
        fitsGiven(typed.given, listed.given)
      );
    }),
  );
}

/** "Value at risk (VaR)" in its two parts. `initials`: the short part is made of the first letters of the name. */
export function splitAbbreviation(text: string): { name: string; short: string; initials: boolean } | null {
  const [, name, short] = /^([^()[\]]+)[([]([^()[\]]+)[)\]]\s*$/.exec(text) ?? [];
  if (name === undefined || short === undefined) return null;
  const letters = tokenize(short).join('');
  const words = tokenize(name);
  const firsts = (list: string[]) => list.map((word) => word[0]).join('');
  const initials = letters.length > 1 && (letters === firsts(words) || letters === firsts(content(words)));
  return { name, short, initials };
}
