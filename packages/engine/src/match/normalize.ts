import { isKnownWord } from './words';

/** Letters that NFKD does not decompose. Applied after lower-casing. */
const LETTERS: Record<string, string> = { ł: 'l', ø: 'o', ß: 'ss', æ: 'ae', đ: 'd', ı: 'i' };

/** Signs and Greek letters as they are said: β, χ², 2πr, μm, √2. */
const SYMBOLS: Record<string, string> = {
  '√': ' root ',
  '∞': ' infinity ',
  ...Object.fromEntries(
    'α alpha β beta γ gamma δ delta ε epsilon ζ zeta η eta θ theta ι iota κ kappa λ lambda μ mu ν nu ξ xi ο omicron π pi ρ rho σ sigma ς sigma τ tau υ upsilon φ phi χ chi ψ psi ω omega'
      .match(/\S+ \S+/g)!
      .map((pair) => pair.split(' ')),
  ),
};

const SPELLED: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ø: 'oe', å: 'aa' };

/**
 * Splits raw text into lower-case ASCII words. A possessive keeps its mark ("gauss's"), so that keys.ts can read
 * it both ways; every other apostrophe is gone. Signs survive only where they are part of a name: `+` and `#`
 * straight after a letter or digit (c++, f#), `*` after a single letter (A*), "--" after a lone letter (C-- is not C).
 * A sign typed with a space before it still belongs to the name, whatever the name is: "J #", "B + tree",
 * "k-means ++", "C + +". Reading it as a separator would lock in another answer (J, B-tree, k-means).
 */
export function splitWords(text: string): string[] {
  // Most names are plain words, which none of the rules below touch. Skipping them halves the time to load a prompt.
  const clean = /^[a-z0-9 ]*$/i.test(text) ? text.toLowerCase() : cleaned(text);
  const tokens = clean.split(' ').filter(Boolean);
  return tokens.length > 1 && tokens[0] === 'the' ? tokens.slice(1) : tokens;
}

function cleaned(text: string): string {
  return (
    text
      // Pasted text can hold invisible characters inside a word.
      .replace(/(?!\s)\p{Default_Ignorable_Code_Point}/gu, '')
      .replaceAll('♯', '#')
      .replaceAll('×', 'x')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      // Numbers as they are said: 2.7 is not 27, -1 is not 1, and 1/2 is not 12.
      .replace(/(?<=[0-9])\.(?=[0-9])/g, 'point')
      .replace(/^\s*[-−](?=[0-9]+(?:point[0-9]+)?\s*$)/, 'minus ')
      .replace(/(?<=[0-9])⁄(?=[0-9])|(?<=(?<![0-9a-z/])1)\/(?=[2-9](?![0-9/]))/g, ' over ')
      .replace(/(?<=[0-9])\^(?=-?[0-9])/g, 'to')
      .replace(/(?<=[0-9])\s?%(?![a-z0-9])/g, ' percent ')
      .replace(/[α-ω√∞]/g, (c) => SYMBOLS[c]!)
      .replace(/[łøßæđı]/g, (c) => LETTERS[c] ?? c)
      // From here on "’" only stands for a possessive.
      .replace(/([a-z0-9])['’‘`]s(?![a-z0-9])/g, '$1’s')
      .replace(/['‘"“”`]|(?<![a-z0-9])’|’(?!s(?![a-z0-9]))/g, '')
      .replace(/&/g, ' and ')
      // %B and %R are read as they are said; the bare letter names nothing.
      .replace(/%\s?(?=[a-z](?![a-z0-9]))/g, ' percent ')
      // Read as they are said: ".com bubble", and "NT$", "A$" as one word, so that this "a" is no article.
      .replace(/(?<![a-z0-9])\.com(?![a-z0-9])/g, ' dot com')
      .replace(/(?<![a-z0-9])([a-z]{1,3})\$(?![a-z0-9])/g, '$1dollar')
      // Dotted or slashed initials are one word: A.I.G., N.V., U.S., S/A, P/E.
      .replace(/(?<![a-z0-9])[a-z](?:(?:\.\s?|\/)[a-z](?![a-z0-9+#*’]))+/g, (run) => run.replace(/[^a-z]/g, ''))
      .replace(/\+\s+\+/g, '++')
      .replace(/([a-z0-9])\.?\s*(\+\+)(?![a-z0-9+#])/g, '$1$2')
      .replace(/(?<![a-z0-9])([a-z])\s+#(?![a-z0-9+#])/g, '$1#')
      // One "+" may also mean "and": it joins only a lone letter that a whole word follows (not "S + P 500").
      .replace(/(?<![a-z0-9])([a-z])\s+\+(?=\s+[a-z]{2})/g, '$1+')
      .replace(/(?<![a-z0-9])([a-z])--(?![a-z0-9-])/g, '$1¦')
      // An "a" tied to the next word by a sign is part of the name, not an article: A.NET, A-0, A-Mark.
      .replace(/(?<![a-z0-9])a[^a-z0-9\s*+#’]+(?=[a-z0-9])/g, 'a')
      // Signs are kept where described above; anything else that is not [a-z0-9] is a separator.
      .replace(
        /((?<![a-z0-9])[a-z]\*(?![a-z0-9*])|[a-z0-9][+#]*|[’¦])|[^a-z0-9]/g,
        (_, kept: string | undefined) => kept ?? ' ',
      )
      .replaceAll('’', "'")
      .replaceAll('¦', '--')
  );
}

/** The umlauts written out, as Germans do without the key: Goedel, Hoelder. null for a text without any. */
export function spellOut(text: string): string | null {
  const out = text.normalize('NFC').replace(/[äöüøå]/gi, (c) => SPELLED[c.toLowerCase()]!);
  return out === text.normalize('NFC') ? null : out;
}

/** Lower-case ASCII tokens, without a leading "the". "a" and "an" stay: they may be initials (see keys.ts). */
export function tokenize(text: string): string[] {
  return splitWords(text).map((word) => word.replace("'", ''));
}

/** The literal key of a text: its tokens joined. */
export function normalize(text: string): string {
  return tokenize(text).join('');
}

/** Nothing a person could see: spaces, controls, zero-width and other invisible characters only. */
export function isBlank(text: string): boolean {
  return /^[\p{White_Space}\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cf}\u2800]*$/u.test(text);
}

function singular(token: string): string {
  if (token.length < 4) return token;
  // Short words lose the "s" alone: ties, pies, uses.
  if (token.endsWith('ies') && token.length > 4) return `${token.slice(0, -3)}y`;
  // Of the -ses words of five letters only these two lose "es"; roses, cases and Moses are not ros, cas and mos.
  if (/^(?:gas|bus)es$/.test(token)) return token.slice(0, -2);
  if (/^.{2}ses$/.test(token)) return token.slice(0, -1);
  if (/(?:s|x|z|ch|sh)es$/.test(token) && token.length > 4) return token.slice(0, -2);
  if (/[^sui]s$/.test(token)) return token.slice(0, -1);
  return token;
}

/** Folds a simple plural on the last token. */
export function stem(tokens: string[]): string[] {
  const last = tokens.at(-1);
  return last === undefined ? [] : [...tokens.slice(0, -1), singular(last)];
}

/**
 * The other reading of a last token in -ses or -zes: only the "s" is the plural (houses, sizes), where `stem`
 * takes "es" (gases, lenses). Spelling cannot tell them apart, so lookup tries both. null for any other token.
 */
export function stemKeepingE(tokens: string[]): string[] | null {
  const last = tokens.at(-1);
  if (last === undefined || last.length < 4 || !/[sz]es$/.test(last)) return null;
  return [...tokens.slice(0, -1), last.slice(0, -1)];
}

/**
 * The plurals that `stem` leaves alone because most words in -is and -us are not plurals (basis, status):
 * CPIs, kiwis, leus, and codes that end in a digit (M2s). Only for typed text, as a last reading: a name must
 * never be indexed under "basi". null for any other token, for short codes (BIS is not BI) and for real words.
 */
export function stemBareS(tokens: string[]): string[] | null {
  const last = tokens.at(-1);
  if (last === undefined || !/^(?:.{2,}[iu]|.+[0-9])s$/.test(last) || /[sx]is$/.test(last)) return null;
  return isKnownWord(last) ? null : [...tokens.slice(0, -1), last.slice(0, -1)];
}

/** Currencies whose plural is not made with "s", as players write it: 100 Swedish kronor. */
const PLURALS: Record<string, string> = {
  kronor: 'krona',
  kronur: 'krona',
  kroner: 'krone',
  reais: 'real',
  lei: 'leu',
  leva: 'lev',
  koruny: 'koruna',
  korun: 'koruna',
  zlote: 'zloty',
  zlotych: 'zloty',
  lire: 'lira',
};

/** Plurals that follow no "s" rule: kronor, reais, potatoes. Only for typed text. null for any other last token. */
export function stemIrregular(tokens: string[]): string[] | null {
  const last = tokens.at(-1);
  if (last === undefined) return null;
  const one = PLURALS[last] ?? PLURALS[singular(last)] ?? (/^.{3,}oes$/.test(last) ? last.slice(0, -2) : null);
  return one === null ? null : [...tokens.slice(0, -1), one];
}
