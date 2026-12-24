import type { ScoringTierId } from '@quantillion/shared';

export interface IndexedAnswer {
  id: string;
  display: string;
  tier: ScoringTierId;
  fact?: string;
}
export interface FuzzyEntry {
  key: string;
  answerId: string;
}
export interface PromptIndex {
  promptId: string;
  answers: Map<string, IndexedAnswer>;
  /** normalised key -> answer id */
  exact: Map<string, string>;
  /** normalised key -> answer ids (declared ambiguous) */
  ambiguous: Map<string, string[]>;
  /** keys eligible for typo tolerance (length >= 5, no digit, answer not noFuzzy) */
  fuzzy: FuzzyEntry[];
  strip: { prefix: string[][]; suffix: string[][] };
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
