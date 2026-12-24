/** Letters that NFKD does not decompose. Applied after lower-casing. */
const LETTERS: Record<string, string> = { ł: 'l', ø: 'o', ß: 'ss', æ: 'ae', đ: 'd', ı: 'i' };
const ARTICLES = new Set(['the', 'a', 'an']);

/** Splits raw text into lower-case ASCII tokens. `+` and `#` survive only straight after a letter or digit (c++, f#). */
export function tokenize(text: string): string[] {
  const clean = text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[łøßæđı]/g, (c) => LETTERS[c] ?? c)
    .replace(/['’‘"“”`]/g, '')
    .replace(/&/g, ' and ')
    // "C #", "C ++" and "F #" are the language names typed with a space.
    .replace(/\b([cf])\s+(#|\+\+)(?![a-z0-9+#])/g, '$1$2')
    // A run of + or # is kept when it follows [a-z0-9]; anything else that is not [a-z0-9] is a separator.
    .replace(/([a-z0-9][+#]*)|[^a-z0-9]/g, (_, kept: string | undefined) => kept ?? ' ');
  const tokens = clean.split(' ').filter(Boolean);
  return tokens.length > 1 && ARTICLES.has(tokens[0]!) ? tokens.slice(1) : tokens;
}

export function normalize(text: string): string {
  return tokenize(text).join('');
}

function singular(token: string): string {
  if (token.length < 4) return token;
  if (token.endsWith('ies')) return `${token.slice(0, -3)}y`;
  if (/(?:s|x|z|ch|sh)es$/.test(token)) return token.slice(0, -2);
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
