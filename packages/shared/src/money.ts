/** "$1,000": whole dollars with a comma. The only way the game writes money. */
export function formatMoney(dollars: number): string {
  return `$${Math.round(dollars).toLocaleString('en-US')}`;
}

/** "+$850", what an answer made. Nothing made is a plain "$0". */
export function formatGain(dollars: number): string {
  return dollars > 0 ? `+${formatMoney(dollars)}` : formatMoney(dollars);
}

/** "1,850 dollars", for sentences that are read aloud. */
export function speakMoney(dollars: number): string {
  return `${Math.round(dollars).toLocaleString('en-US')} dollars`;
}
