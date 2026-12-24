import type { RankId } from './ranks';
import type { ScoringTierId, TierId } from './tiers';

/* ---------- Public (browser-visible) types. Nothing here may carry an unrevealed answer. ---------- */

export type RunMode = 'daily' | 'practice';
export type RoundStatus = 'pending' | 'open' | 'done';
/**
 * Server view of a run at serverNow.
 * idle: no round is open (before round 1, or between rounds). countdown: round open, clock not started.
 * answering: clock running. finished: all 7 rounds done.
 */
export type RunPhase = 'idle' | 'countdown' | 'answering' | 'finished';

export interface PromptPublic {
  id: string;
  /** "Name a currency in circulation." */
  text: string;
  /** Short label for tables: "Currency". */
  label: string;
  /** Kicker above the prompt: "WORLD MARKETS". */
  category: string;
  /** One sentence that says what counts. Always shown under the prompt. */
  scope: string;
  /** YYYY-MM-DD the list is frozen to. */
  asOf: string;
  difficulty: 1 | 2 | 3;
}

/** Real counts from finished daily rounds. Present only when total >= TALLY_MIN_SAMPLE. */
export interface TallyView {
  /** Daily players who scored with this answer. */
  count: number;
  /** Daily players who completed this prompt (any outcome). */
  total: number;
}

export interface RoundResult {
  tier: TierId;
  profit: number;
  reason: 'accepted' | 'timeout';
  /** Canonical answer. null on timeout. fact is set only for the jackpot answer. */
  answer: { display: string; fact?: string } | null;
  /** What the player typed for the scoring attempt (trimmed), else null. */
  typed: string | null;
  viaSuggestion: boolean;
  /** Clock time used, 0..roundMs. null on timeout. */
  elapsedMs: number | null;
  /** Attempts made in the round, including the scoring one. */
  attempts: number;
  /** 8 hex chars. Seeds the tower drawing. Same answer on the same prompt gives the same seed. */
  seed: string;
  tally?: TallyView;
}

export interface RoundView {
  index: number;
  status: RoundStatus;
  /** null until the round has been started. */
  prompt: PromptPublic | null;
  result: RoundResult | null;
}

export interface SuggestionView {
  id: string;
  display: string;
}

export interface CurrentRound {
  index: number;
  /** Server epoch ms when the clock starts (start call + countdownMs). */
  startsAt: number;
  /** Server epoch ms when the clock ends (startsAt + roundMs). */
  deadlineAt: number;
  attemptsLeft: number;
  /** A "did you mean" that is still waiting for confirmation. */
  suggestion: SuggestionView | null;
}

export interface Percentile {
  /** Finished daily runs today with a strictly lower total. */
  below: number;
  /** Finished daily runs today, including this one. */
  sample: number;
}

export interface RunSnapshot {
  runId: string;
  mode: RunMode;
  /** New York day the run belongs to (the day it was created). */
  dayId: string;
  /** Daily runs only. */
  sheetNo: number | null;
  phase: RunPhase;
  /** Open round if any, else next pending round, else 7. */
  roundIndex: number;
  /** Always 7 entries. */
  rounds: RoundView[];
  total: number;
  /** Set when finished. */
  rank: RankId | null;
  /** Set while a round is open. */
  current: CurrentRound | null;
  /** Finished daily runs only, and only when sample >= PERCENTILE_MIN_SAMPLE. */
  percentile: Percentile | null;
  createdAt: number;
  finishedAt: number | null;
  serverNow: number;
}

export interface DayInfo {
  dayId: string;
  sheetNo: number;
  /** Epoch ms of the next midnight in America/New_York. */
  resetsAt: number;
}

export interface PublicConfig {
  rounds: number;
  roundMs: number;
  countdownMs: number;
  maxAnswerChars: number;
  /** true in the single-file preview build. */
  standalone: boolean;
  version: string;
}

/* ---------- API: requests and responses ---------- */

/** GET /api/session */
export interface SessionResponse {
  serverNow: number;
  day: DayInfo;
  config: PublicConfig;
  /** This guest's daily run for day.dayId, if it exists. */
  daily: RunSnapshot | null;
  /** This guest's latest practice run, if it is not finished. */
  practice: RunSnapshot | null;
}

/** POST /api/runs */
export interface CreateRunRequest {
  mode: RunMode;
}

/** POST /api/runs/:runId/rounds/:n/answer */
export interface AnswerRequest {
  /** Raw text, 1..MAX_ANSWER_CHARS after trim. May be empty only when suggestionId is set. */
  text: string;
  /** Client-generated id (UUID). Resending the same id returns the same outcome and changes nothing. */
  attemptId: string;
  /** Confirms the pending suggestion with this id. text is ignored. */
  suggestionId?: string;
  /** The client clock has run out: score an exact match if there is one, otherwise close the round now. */
  final?: boolean;
}

export type AnswerResponse =
  | { status: 'accepted'; result: RoundResult; run: RunSnapshot; serverNow: number }
  /** The round is closed with no score (clock over, or final without a match). */
  | { status: 'late'; result: RoundResult; run: RunSnapshot; serverNow: number }
  | { status: 'unknown'; attemptsLeft: number; serverNow: number }
  /** Near a listed answer, which is not revealed. */
  | { status: 'close'; attemptsLeft: number; serverNow: number }
  | { status: 'suggest'; suggestion: SuggestionView; attemptsLeft: number; serverNow: number }
  | { status: 'ambiguous'; options: string[]; attemptsLeft: number; serverNow: number }
  /** MAX_ATTEMPTS_PER_ROUND reached. The round stays open until the clock ends. */
  | { status: 'locked'; attemptsLeft: 0; serverNow: number };

export type AnswerStatus = AnswerResponse['status'];

export interface SheetAnswer {
  display: string;
  tier: ScoringTierId;
  profit: number;
  /** Jackpot answer only. */
  fact?: string;
  /** Real tally. Present only when the sheet's total is present. */
  count?: number;
  /** true for the answer this player scored with. */
  yours?: boolean;
}

/** GET /api/runs/:runId/rounds/:n/sheet (finished runs only) */
export interface SheetResponse {
  index: number;
  prompt: PromptPublic;
  /** Sorted by tier (fattail first), then display A-Z. */
  answers: SheetAnswer[];
  tierCounts: Record<ScoringTierId, number>;
  /** Daily players who completed this prompt. null below TALLY_MIN_SAMPLE. */
  total: number | null;
  serverNow: number;
}

export interface HealthResponse {
  ok: true;
  version: string;
  contentVersion: string;
  prompts: number;
  serverNow: number;
}

/* ---------- Errors ---------- */

export const ERROR_CODES = {
  BAD_REQUEST: 400,
  NO_SESSION: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  ROUND_NOT_AVAILABLE: 409,
  ROUND_NOT_OPEN: 409,
  DAILY_NOT_FINISHED: 409,
  RUN_NOT_FINISHED: 409,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  INTERNAL: 500,
  UNAVAILABLE: 503,
} as const;
export type ErrorCode = keyof typeof ERROR_CODES;

export interface ApiErrorBody {
  error: { code: ErrorCode; message: string };
  /** Sent with ROUND_NOT_AVAILABLE and ROUND_NOT_OPEN so the client can resync without another call. */
  run?: RunSnapshot;
  serverNow: number;
}
