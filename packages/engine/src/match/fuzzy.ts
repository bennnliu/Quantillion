import { isOrdinaryKey } from './words';

const MIN_FUZZY_LENGTH = 5;
const TWO_EDIT_LENGTH = 9;
const LONGER_LENGTH = 8;

/** Typo tolerance never applies to short keys or to keys with a digit (tickers, codes, years). */
export function isFuzzyKey(key: string): boolean {
  return key.length >= MIN_FUZZY_LENGTH && !/[0-9]/.test(key);
}

/**
 * May this typed key be read as a misspelling? Not when it is a word the player meant as typed ("money" is not
 * Monkey), and not when its length only comes from a spelled-out "&" ("s&j").
 */
export function isTypable(key: string): boolean {
  return isFuzzyKey(key) && !isOrdinaryKey(key) && !/^[a-z]and[a-z]$/.test(key);
}

/**
 * Optimal-string-alignment distance: insert, delete, substitute, swap adjacent.
 * Returns max + 1 when the distance exceeds max. Only cells within max of the diagonal are computed.
 */
export function editDistance(a: string, b: string, max: number): number {
  const over = max + 1;
  if (Math.abs(a.length - b.length) > max) return over;
  // A shared start or end never changes the distance.
  let start = 0;
  let endA = a.length;
  let endB = b.length;
  while (start < endA && start < endB && a.charCodeAt(start) === b.charCodeAt(start)) start++;
  while (endA > start && endB > start && a.charCodeAt(endA - 1) === b.charCodeAt(endB - 1)) {
    endA--;
    endB--;
  }
  const rows = endA - start;
  const cols = endB - start;
  if (rows === 0 || cols === 0) return Math.min(rows + cols, over);

  let beforePrevious = new Array<number>(cols + 1).fill(over);
  let previous = Array.from({ length: cols + 1 }, (_, j) => Math.min(j, over));
  let previousMin = 0;
  for (let i = 1; i <= rows; i++) {
    const row = new Array<number>(cols + 1).fill(over);
    if (i <= max) row[0] = i;
    let rowMin = row[0]!;
    const charA = a.charCodeAt(start + i - 1);
    const to = Math.min(cols, i + max);
    for (let j = Math.max(1, i - max); j <= to; j++) {
      const charB = b.charCodeAt(start + j - 1);
      let d = Math.min(previous[j]! + 1, row[j - 1]! + 1, previous[j - 1]! + (charA === charB ? 0 : 1));
      if (i > 1 && j > 1 && charA === b.charCodeAt(start + j - 2) && a.charCodeAt(start + i - 2) === charB) {
        d = Math.min(d, beforePrevious[j - 2]! + 1);
      }
      row[j] = d;
      if (d < rowMin) rowMin = d;
    }
    // The next row builds on this one, or on the previous one through a swap that costs 1.
    if (rowMin > max && previousMin + 1 > max) return over;
    beforePrevious = previous;
    previous = row;
    previousMin = rowMin;
  }
  return Math.min(previous[cols]!, over);
}

/** The one definition of "near": same first character and at most 1 edit (2 when both keys have 9+ characters). */
export function isNear(a: string, b: string): boolean {
  if (a[0] !== b[0]) return false;
  const max = Math.min(a.length, b.length) >= TWO_EDIT_LENGTH ? 2 : 1;
  return Math.abs(a.length - b.length) <= max && editDistance(a, b, max) <= max;
}

/** Two edits from eight characters up, when the first two letters agree (Ichimuko, Ichimoku). See match.ts. */
export function isNearLonger(a: string, b: string): boolean {
  if (a[0] !== b[0] || a[1] !== b[1] || Math.min(a.length, b.length) < LONGER_LENGTH) return false;
  return Math.abs(a.length - b.length) <= 2 && editDistance(a, b, 2) <= 2;
}
