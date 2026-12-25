import type { ScoringTierId } from '@quantillion/shared';

export interface IndexedAnswer {
  id: string;
  display: string;
  tier: ScoringTierId;
  fact?: string;
}
export interface FuzzyEntry {
  key: string;
  /** The words that `key` joins. */
  words: string[];
  answerId: string;
}
/** A listed name in words, for the readings that only ever suggest (loose.ts). */
export interface ListedName {
  answerId: string;
  /** Without years. */
  words: string[];
  years: string[];
  /** The author excluded the answer from suggestions. */
  noFuzzy: boolean;
  /** Written with a leading "The", which words leaves out: The Big Short may be "TBS". */
  the: boolean;
}
export interface PromptIndex {
  promptId: string;
  answers: Map<string, IndexedAnswer>;
  /** key of a listed name, as written or with a plural, possessive or article undone -> answer id */
  exact: Map<string, string>;
  /** key of a listed name without the prompt's optional words -> answer id. Looser than `exact`. */
  shortened: Map<string, string>;
  /**
   * shortened keys that say too little by themselves ("china", "power"). They count only for a text that lost one of
   * the same optional words: "Power Corp" for Power Corporation, not "power" and not "power company". Any optional
   * word will do for a country: "China bourse".
   */
  needsContext: Map<string, { answerId: string; dropped: Set<string> }>;
  /** folded or shortened keys that two answers share: they match neither, and end the lookup */
  contested: Set<string>;
  /** normalised key -> answer ids (declared ambiguous). Empty: a surname that is not enough, with nobody to offer. */
  ambiguous: Map<string, string[]>;
  /** keys eligible for typo tolerance (length >= 5, no digit, answer not noFuzzy) */
  fuzzy: FuzzyEntry[];
  strip: { prefix: string[][]; suffix: string[][] };
  names: ListedName[];
  /** answer id -> the years its names give, and the years that ask a question it is part of */
  years: Map<string, Set<string>>;
  /** Many answers carry a year: a prompt about events, where a year behind a name is a date and not a version. */
  dated: boolean;
  /** The answers are people (the prompt strips "{title}"). */
  people: boolean;
}
export type IndexIssue =
  | { level: 'error'; code: 'ALIAS_COLLISION'; key: string; answers: string[] }
  | { level: 'error'; code: 'EMPTY_KEY'; answer: string; alias: string }
  | { level: 'error'; code: 'AMBIGUOUS_UNKNOWN_ANSWER'; text: string; answer: string }
  | { level: 'error'; code: 'AMBIGUOUS_SHADOWS_EXACT'; key: string }
  | { level: 'warn'; code: 'NEAR_NEIGHBOURS'; a: string; b: string; keyA: string; keyB: string }
  | { level: 'warn'; code: 'DERIVED_KEY_DROPPED'; key: string; answers: string[] };
export type MatchOutcome =
  | { kind: 'exact'; answerId: string }
  | { kind: 'ambiguous'; answerIds: string[] }
  | { kind: 'suggest'; answerId: string }
  | { kind: 'close' }
  | { kind: 'unknown' };
