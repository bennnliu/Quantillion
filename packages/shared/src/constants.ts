/** Game constants. Timing values are defaults: the server may override them (tests) and always reports the effective values in PublicConfig. */
export const ROUNDS = 7;
export const ROUND_MS = 25_000;
export const COUNTDOWN_MS = 3_000;
/** Server-only tolerance for network latency after deadlineAt. Never shown to the player. */
export const GRACE_MS = 1_500;
export const MAX_ANSWER_CHARS = 60;
export const MAX_ATTEMPTS_PER_ROUND = 40;
export const MAX_SUGGESTIONS_PER_ROUND = 3;
export const MAX_AMBIGUOUS_OPTIONS = 4;
/** A per-answer tally is shown only when at least this many daily players have completed the prompt. */
export const TALLY_MIN_SAMPLE = 50;
/** A percentile is shown only when at least this many daily runs have finished that day. */
export const PERCENTILE_MIN_SAMPLE = 100;
export const MAX_PROFIT_PER_ROUND = 1_000;
export const MAX_PROFIT = ROUNDS * MAX_PROFIT_PER_ROUND;
/** Dollars per storey: the height of a tower is its profit. */
export const PROFIT_PER_FLOOR = 50;
export const TIME_ZONE = 'America/New_York';
/** Your launch day (New York): it becomes Sheet No. 1. This is the only line to change for a launch. */
const LAUNCH_DAY = '2026-12-24';
/** Set by Vitest in its workers and in the servers they start. There is no `process` in the browser. */
const UNDER_TEST = !!(globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.VITEST;
/** Calendar day (New York) of Sheet No. 1. Tests number sheets from a fixed day, so that a launch does not break them. */
export const SHEET_EPOCH_DAY = UNDER_TEST ? '2026-12-24' : LAUNCH_DAY;
/** All fact lists are frozen to this date and the UI prints it in each scope line. */
export const CONTENT_AS_OF = '2026-11-30';
export const COOKIE_NAME = 'qid';
export const COOKIE_MAX_AGE_S = 400 * 24 * 60 * 60;
export const CSRF_HEADER = 'x-quantillion';
export const ORIGIN_VERIFY_HEADER = 'x-origin-verify';
export const API_BASE = '/api';
export const DAILY_RUN_TTL_S = 35 * 24 * 60 * 60;
export const PRACTICE_RUN_TTL_S = 2 * 24 * 60 * 60;
