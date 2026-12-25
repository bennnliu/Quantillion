import type { PromptPublic, RoundStatus, RunMode, SuggestionView } from './types';
import type { ScoringTierId, TierId } from './tiers';

/* ---------- Server-only types. Never import this file from apps/web (the standalone build is the one exception). ---------- */

/** A fully expanded answer, as the engine sees it. */
export interface AnswerData {
  id: string;
  display: string;
  /** Raw alias strings as authored. display is always matched too. */
  aliases: string[];
  tier: ScoringTierId;
  fact?: string;
  /** true: never reached by typo tolerance. */
  noFuzzy?: boolean;
}

export interface AmbiguousEntry {
  /** Raw text that names more than one answer ("Morgan"). */
  text: string;
  /** Answer ids it could mean (2 or more). */
  answers: string[];
}

/** A fully expanded prompt (output of the content loader). */
export interface PromptData extends PromptPublic {
  slot: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  strip: { prefix: string[]; suffix: string[] };
  answers: AnswerData[];
  ambiguous: AmbiguousEntry[];
}

export interface ContentBundle {
  /** Short hash of the bundle. */
  version: string;
  prompts: PromptData[];
  /** schedule[i] = the 7 prompt ids (slot 1..7) for sheet No. i+1. Wraps round when exhausted. */
  schedule: string[][];
  /** Pairs of prompt ids that must never share a sheet. */
  conflicts: [string, string][];
}

export type AttemptOutcome =
  | { status: 'accepted' }
  | { status: 'late' }
  | { status: 'unknown' }
  | { status: 'close' }
  | { status: 'suggest'; suggestion: SuggestionView }
  | { status: 'ambiguous'; options: string[] }
  | { status: 'locked' };

export interface StoredResult {
  tier: TierId;
  profit: number;
  reason: 'accepted' | 'timeout';
  answerId: string | null;
  display: string | null;
  fact: string | null;
  typed: string | null;
  viaSuggestion: boolean;
  elapsedMs: number | null;
  attempts: number;
  seed: string;
  resolvedAt: number;
}

export interface RoundRecord {
  promptId: string;
  status: RoundStatus;
  /** Copied from content when the round starts, so a content deploy cannot change a run in progress. */
  prompt: PromptPublic | null;
  /** Server time of the start call. */
  startedAt: number | null;
  startsAt: number | null;
  deadlineAt: number | null;
  attempts: number;
  /** What was entered and not accepted, in order. For the owner's log: never sent to the browser. Absent when there is none. */
  guesses?: { text: string; at: number }[];
  suggestionsUsed: number;
  suggestion: { id: string; answerId: string; display: string } | null;
  /** Last processed attempt, for idempotent replays. */
  last: { attemptId: string; outcome: AttemptOutcome } | null;
  result: StoredResult | null;
}

export interface RunRecord {
  runId: string;
  guestId: string;
  mode: RunMode;
  dayId: string;
  sheetNo: number | null;
  /** Always 7. */
  rounds: RoundRecord[];
  total: number;
  createdAt: number;
  updatedAt: number;
  finishedAt: number | null;
  /** Optimistic lock. 1 when created; set by Store.commitRun to expectedVersion + 1. The engine never changes it. */
  version: number;
}

/** Side effects of a transition. Applied by the API after the run write has succeeded (at most once). */
export type Effect =
  /** A daily round resolved. answerId null = no score. */
  | { type: 'tally'; promptId: string; answerId: string | null }
  /** A daily run finished. */
  | { type: 'finish'; dayId: string; total: number }
  /** An unrecognised string, logged without identity to grow the lists. */
  | { type: 'reject'; promptId: string; norm: string };

export interface PromptTallies {
  total: number;
  counts: Record<string, number>;
}

export interface ScoreHistogram {
  total: number;
  /** key = total profit in dollars as a string. */
  buckets: Record<string, number>;
}

export interface RunConfig {
  roundMs: number;
  countdownMs: number;
  graceMs: number;
  maxAttempts: number;
  maxSuggestions: number;
}
