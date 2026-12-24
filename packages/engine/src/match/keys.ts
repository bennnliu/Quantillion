import { stem, stemKeepingE, tokenize } from './normalize';
import type { PromptIndex } from './types';

type Strip = PromptIndex['strip'];

/** Length of the longest sequence found at the start (or end) of tokens, or 0. */
function longestMatch(tokens: string[], sequences: string[][], side: 'start' | 'end'): number {
  let best = 0;
  for (const seq of sequences) {
    if (seq.length <= best || seq.length > tokens.length) continue;
    const offset = side === 'start' ? 0 : tokens.length - seq.length;
    if (seq.every((token, i) => tokens[offset + i] === token)) best = seq.length;
  }
  return best;
}

/** Tokens without one optional prefix and one optional suffix. null if nothing was removed or nothing would be left. */
function stripTokens(tokens: string[], strip: Strip): string[] | null {
  const afterPrefix = tokens.slice(longestMatch(tokens, strip.prefix, 'start'));
  const rest = afterPrefix.slice(0, afterPrefix.length - longestMatch(afterPrefix, strip.suffix, 'end'));
  return rest.length === 0 || rest.length === tokens.length ? null : rest;
}

/** The lookup keys of a text by role. Every key is non-empty; `all` is in lookup order without repeats. */
export interface KeySet {
  /** K1, or '' when the text holds nothing matchable. */
  primary: string;
  /** K2, or null when no strip words were removed. */
  stripped: string | null;
  all: string[];
}

export function keySet(text: string, strip: Strip): KeySet {
  const tokens = tokenize(text);
  if (tokens.length === 0) return { primary: '', stripped: null, all: [] };
  const rest = stripTokens(tokens, strip);
  const primary = tokens.join('');
  const stripped = rest ? rest.join('') : null;
  const all = new Set([primary]);
  if (stripped !== null) all.add(stripped);
  for (const words of rest ? [tokens, rest] : [tokens]) {
    // The longer singular goes first: "cases" means "case" before it means "cas".
    const withE = stemKeepingE(words);
    if (withE) all.add(withE.join(''));
    all.add(stem(words).join(''));
  }
  return { primary, stripped, all: [...all] };
}

export function candidateKeys(text: string, strip: Strip): string[] {
  return keySet(text, strip).all;
}
