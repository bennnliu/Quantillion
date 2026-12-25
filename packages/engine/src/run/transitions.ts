import {
  type AnswerRequest,
  type AttemptOutcome,
  type Effect,
  hash8,
  MAX_ANSWER_CHARS,
  MAX_AMBIGUOUS_OPTIONS,
  type PromptData,
  type PromptPublic,
  ROUNDS,
  type RoundRecord,
  type RunConfig,
  type RunMode,
  type RunRecord,
  TIERS,
} from '@quantillion/shared';
import { type IndexedAnswer, isBlank, matchAnswer, normalize, type PromptIndex } from '../match';
import { RunError, type SubmitDeps, type Transition } from './types';

/*
 * Pure transitions over RunRecord. Inputs are never mutated, `version` is never touched, and an unchanged
 * transition returns the very same record. Callers run `settle` first and pass its result on.
 */

export function createRun(a: {
  runId: string;
  guestId: string;
  mode: RunMode;
  dayId: string;
  sheetNo: number | null;
  promptIds: string[];
  now: number;
}): RunRecord {
  if (a.promptIds.length !== ROUNDS) {
    throw new Error(`createRun: expected ${ROUNDS} prompt ids, got ${a.promptIds.length}`);
  }
  return {
    runId: a.runId,
    guestId: a.guestId,
    mode: a.mode,
    dayId: a.dayId,
    sheetNo: a.sheetNo,
    rounds: a.promptIds.map((promptId) => ({
      promptId,
      status: 'pending',
      prompt: null,
      startedAt: null,
      startsAt: null,
      deadlineAt: null,
      attempts: 0,
      suggestionsUsed: 0,
      suggestion: null,
      last: null,
      result: null,
    })),
    total: 0,
    createdAt: a.now,
    updatedAt: a.now,
    finishedAt: null,
    version: 1,
  };
}

/** Times out an open round whose clock and grace have both passed, and finishes a run whose rounds are all done. */
export function settle(run: RunRecord, now: number, cfg: RunConfig): Transition {
  const open = run.rounds.findIndex((r) => r.status === 'open');
  if (open >= 0) {
    const round = run.rounds[open]!;
    return isExpired(round, now, cfg)
      ? commitRound(run, open, timedOut(round, round.deadlineAt!), now)
      : unchanged(run);
  }
  if (run.finishedAt !== null) return unchanged(run);
  const { run: finished, effects } = finishIfDone(run);
  return finished === run ? unchanged(run) : { run: { ...finished, updatedAt: now }, effects, changed: true };
}

export function startRound(run: RunRecord, n: number, prompt: PromptData, now: number, cfg: RunConfig): Transition {
  const round = roundAt(run, n);
  if (round.status === 'open') return unchanged(run);
  const blocked = run.rounds.some((r) => r.status === 'open');
  if (blocked || run.rounds.findIndex((r) => r.status === 'pending') !== n) {
    throw new RunError('ROUND_NOT_AVAILABLE', `Round ${n} cannot be started now.`);
  }
  if (prompt.id !== round.promptId) {
    throw new Error(`startRound: round ${n} uses prompt ${round.promptId}, got ${prompt.id}`);
  }
  const startsAt = now + cfg.countdownMs;
  return commitRound(
    run,
    n,
    {
      ...round,
      status: 'open',
      prompt: publicPrompt(prompt),
      startedAt: now,
      startsAt,
      deadlineAt: startsAt + cfg.roundMs,
    },
    now,
  );
}

export function submitAnswer(
  run: RunRecord,
  n: number,
  req: AnswerRequest,
  now: number,
  deps: SubmitDeps,
): Transition & { outcome: AttemptOutcome } {
  const { cfg, index } = deps;
  const round = roundAt(run, n);
  if (round.last?.attemptId === req.attemptId) return { ...unchanged(run), outcome: round.last.outcome };
  // The expiry check only matters to a caller that skipped settle: a late answer must never score.
  if (round.status !== 'open' || isExpired(round, now, cfg)) {
    throw new RunError('ROUND_NOT_OPEN', `Round ${n} is not open.`);
  }
  if (index.promptId !== round.promptId) {
    throw new Error(`submitAnswer: round ${n} uses prompt ${round.promptId}, got index ${index.promptId}`);
  }

  // Invisible characters get past the API's empty check. An empty box is not a guess, so it costs no attempt.
  if (req.suggestionId === undefined && !req.final && isBlank(req.text)) {
    return { ...unchanged(run), outcome: { status: 'unknown' } };
  }

  const verdict = judge(round, req, deps);
  const counted: RoundRecord = {
    ...round,
    // Capped: confirming a suggestion is allowed at the cap and must not take the count past it.
    attempts: verdict.kind === 'locked' ? round.attempts : Math.min(round.attempts + 1, cfg.maxAttempts),
    suggestion: null,
  };
  const effects: Effect[] = [];
  let next: RoundRecord;
  let outcome: AttemptOutcome;

  switch (verdict.kind) {
    case 'accept':
      outcome = { status: 'accepted' };
      next = accepted(counted, verdict.answer, verdict.viaSuggestion ? null : req.text.trim(), now, cfg);
      break;
    case 'suggest': {
      const { id: answerId, display } = verdict.answer;
      const id = deps.newId();
      outcome = { status: 'suggest', suggestion: { id, display } };
      next = { ...counted, suggestionsUsed: round.suggestionsUsed + 1, suggestion: { id, answerId, display } };
      break;
    }
    case 'ambiguous':
      outcome = { status: 'ambiguous', options: verdict.options };
      next = counted;
      break;
    case 'unknown':
      if (verdict.norm !== '') effects.push({ type: 'reject', promptId: round.promptId, norm: verdict.norm });
      outcome = { status: 'unknown' };
      next = counted;
      break;
    default:
      outcome = { status: verdict.kind };
      next = counted;
  }

  if (req.final && outcome.status !== 'accepted') {
    outcome = { status: 'late' };
    next = timedOut(next, now);
  }

  const typed = req.text.trim();
  if (outcome.status !== 'accepted' && verdict.kind !== 'locked' && req.suggestionId === undefined && typed) {
    next = { ...next, guesses: [...(round.guesses ?? []), { text: typed, at: now }] };
  }

  const t = commitRound(run, n, { ...next, last: { attemptId: req.attemptId, outcome } }, now);
  return { ...t, effects: [...effects, ...t.effects], outcome };
}

export function closeRound(run: RunRecord, n: number, now: number, cfg: RunConfig): Transition {
  const round = roundAt(run, n);
  if (round.status === 'pending') throw new RunError('ROUND_NOT_OPEN', `Round ${n} has not been started.`);
  if (round.status === 'done') return unchanged(run);
  if (isExpired(round, now, cfg)) return settle(run, now, cfg);
  return commitRound(run, n, timedOut(round, now), now);
}

/* ---------- internals ---------- */

type Verdict =
  | { kind: 'accept'; answer: IndexedAnswer; viaSuggestion: boolean }
  | { kind: 'suggest'; answer: IndexedAnswer }
  | { kind: 'ambiguous'; options: string[] }
  /** norm is '' when there is nothing worth logging. */
  | { kind: 'unknown'; norm: string }
  | { kind: 'close' }
  | { kind: 'locked' };

function judge(round: RoundRecord, req: AnswerRequest, { cfg, index }: SubmitDeps): Verdict {
  const pending = req.suggestionId !== undefined && round.suggestion?.id === req.suggestionId ? round.suggestion : null;
  // Confirming the pending suggestion is not a new guess, so the cap does not apply to it.
  if (!pending && round.attempts >= cfg.maxAttempts) return { kind: 'locked' };

  if (req.suggestionId !== undefined) {
    // A content deploy may have removed the suggested answer since it was offered.
    const answer = pending && index.answers.get(pending.answerId);
    return answer ? { kind: 'accept', answer, viaSuggestion: true } : { kind: 'unknown', norm: '' };
  }

  const m = matchAnswer(index, req.text, {
    allowFuzzy: !req.final && round.suggestionsUsed < cfg.maxSuggestions,
  });
  switch (m.kind) {
    case 'exact':
      return { kind: 'accept', answer: answerOf(index, m.answerId), viaSuggestion: false };
    case 'suggest':
      return { kind: 'suggest', answer: answerOf(index, m.answerId) };
    case 'ambiguous':
      return { kind: 'ambiguous', options: ambiguousOptions(index, m.answerIds) };
    case 'close':
      return { kind: 'close' };
    case 'unknown':
      return { kind: 'unknown', norm: [...normalize(req.text)].slice(0, MAX_ANSWER_CHARS).join('') };
  }
}

function ambiguousOptions(index: PromptIndex, ids: string[]): string[] {
  return ids
    .map((id) => answerOf(index, id))
    .sort((a, b) => TIERS[a.tier].order - TIERS[b.tier].order || a.display.localeCompare(b.display, 'en'))
    .slice(0, MAX_AMBIGUOUS_OPTIONS)
    .map((a) => a.display);
}

function answerOf(index: PromptIndex, id: string): IndexedAnswer {
  const answer = index.answers.get(id);
  if (!answer) throw new Error(`Prompt ${index.promptId} has no answer ${id}`);
  return answer;
}

function accepted(
  round: RoundRecord,
  answer: IndexedAnswer,
  /** null when a suggestion was confirmed. */
  typed: string | null,
  now: number,
  cfg: RunConfig,
): RoundRecord {
  return {
    ...round,
    status: 'done',
    result: {
      tier: answer.tier,
      profit: TIERS[answer.tier].profit,
      reason: 'accepted',
      answerId: answer.id,
      display: answer.display,
      fact: answer.tier === 'fattail' ? (answer.fact ?? null) : null,
      typed: typed ?? answer.display,
      viaSuggestion: typed === null,
      elapsedMs: Math.max(0, Math.min(cfg.roundMs, now - round.startsAt!)),
      attempts: round.attempts,
      seed: hash8(`${round.promptId}:${answer.id}`),
      resolvedAt: now,
    },
  };
}

function timedOut(round: RoundRecord, resolvedAt: number): RoundRecord {
  return {
    ...round,
    status: 'done',
    suggestion: null,
    result: {
      tier: 'none',
      profit: 0,
      reason: 'timeout',
      answerId: null,
      display: null,
      fact: null,
      typed: null,
      viaSuggestion: false,
      elapsedMs: null,
      attempts: round.attempts,
      seed: hash8(`${round.promptId}:none`),
      resolvedAt,
    },
  };
}

/** Writes round n. If that resolves it, adds its score, its tally and, on the last round, the finish. */
function commitRound(run: RunRecord, n: number, round: RoundRecord, now: number): Transition {
  const next: RunRecord = { ...run, rounds: run.rounds.map((r, i) => (i === n ? round : r)), updatedAt: now };
  if (!round.result) return { run: next, effects: [], changed: true };
  const { answerId, profit } = round.result;
  const done = finishIfDone({ ...next, total: run.total + profit });
  const tally: Effect[] = run.mode === 'daily' ? [{ type: 'tally', promptId: round.promptId, answerId }] : [];
  return { run: done.run, effects: [...tally, ...done.effects], changed: true };
}

function finishIfDone(run: RunRecord): { run: RunRecord; effects: Effect[] } {
  if (run.finishedAt !== null || run.rounds.some((r) => r.status !== 'done')) return { run, effects: [] };
  return {
    run: { ...run, finishedAt: Math.max(...run.rounds.map((r) => r.result!.resolvedAt)) },
    effects: run.mode === 'daily' ? [{ type: 'finish', dayId: run.dayId, total: run.total }] : [],
  };
}

function isExpired(round: RoundRecord, now: number, cfg: RunConfig): boolean {
  return round.status === 'open' && now > round.deadlineAt! + cfg.graceMs;
}

function roundAt(run: RunRecord, n: number): RoundRecord {
  const round = run.rounds[n];
  if (!round) throw new RunError('BAD_REQUEST', `There is no round ${n}.`);
  return round;
}

function unchanged(run: RunRecord): Transition {
  return { run, effects: [], changed: false };
}

/** Copies the public fields one by one: PromptData also carries the answers. */
function publicPrompt(p: PromptData): PromptPublic {
  return {
    id: p.id,
    text: p.text,
    label: p.label,
    category: p.category,
    scope: p.scope,
    asOf: p.asOf,
    difficulty: p.difficulty,
  };
}
