import { normalize, tokenize } from '@quantillion/engine';
import type { AmbiguousEntry, AnswerData } from '@quantillion/shared';
import { JACKPOT_TIER } from '@quantillion/shared';

/** The 150 most common surnames in the US census of 2010, and the most common ones of China and India. */
export const COMMON_SURNAMES: ReadonlySet<string> = new Set(
  `
  smith johnson williams brown jones miller davis garcia rodriguez wilson martinez anderson taylor thomas hernandez
  moore martin jackson thompson white lopez lee gonzalez harris clark lewis robinson walker perez hall young allen
  sanchez wright king scott green baker adams nelson hill ramirez campbell mitchell roberts carter phillips evans
  turner torres parker collins edwards stewart flores morris nguyen murphy rivera cook rogers morgan peterson cooper
  reed bailey bell gomez kelly howard ward cox diaz richardson wood watson brooks bennett gray james reyes cruz hughes
  price myers long foster sanders ross morales powell sullivan russell ortiz jenkins gutierrez perry butler barnes
  fisher henderson coleman simmons patterson jordan reynolds hamilton graham kim gonzales alexander ramos wallace
  griffin west cole hayes chavez gibson bryant ellis stevens murray ford marshall owens mcdonald harrison ruiz kennedy
  wells alvarez woods mendoza castillo olson webb washington tucker freeman burns henry vasquez snyder simpson
  crawford jimenez porter mason shaw
  ali chang chen gupta huang khan kumar li lin liu patel shah sharma singh wang wu xu yang zhang zhao zhou zhu
  `.split(/\s+/),
);

const GENERATION = new Set(['jr', 'sr', 'ii', 'iii']);

/** "wilson" for Robert Wilson. null for a single name, and for a place ("Thales of Miletus"). */
function surname(display: string): string | null {
  const words = tokenize(display).filter((word) => !GENERATION.has(word));
  return words.length < 2 || words.at(-2) === 'of' ? null : words.at(-1)!;
}

/**
 * The surnames of listed people that no alias claims. Typing one asks for the first name: with a choice when several
 * people share it, without one ("Which Wilson?") when it belongs to one person, who is not named. So leaving out a
 * surname alias is all it takes to stop a common surname from scoring.
 */
export function openSurnames(answers: readonly AnswerData[], ambiguous: readonly AmbiguousEntry[]): AmbiguousEntry[] {
  const taken = new Set([
    ...answers.flatMap((a) => [a.display, ...a.aliases].map(normalize)),
    ...ambiguous.map((entry) => normalize(entry.text)),
  ]);
  const holders = new Map<string, string[]>();
  for (const { id, display, tier } of answers) {
    const name = surname(display);
    if (!name || taken.has(name)) continue;
    // The jackpot is never named, not even as one of several.
    holders.set(name, [...(holders.get(name) ?? []), ...(tier === JACKPOT_TIER ? [] : [id])]);
  }
  return [...holders].map(([text, ids]) => ({ text, answers: ids.length > 1 ? ids : [] }));
}
