import {
  type CurrentRound,
  type Percentile,
  PERCENTILE_MIN_SAMPLE,
  type PromptTallies,
  type RoundRecord,
  type RoundResult,
  type RunMode,
  type RunPhase,
  type RunRecord,
  type RunSnapshot,
  rankFor,
  type ScoreHistogram,
  type StoredResult,
  TALLY_MIN_SAMPLE,
  type TallyView,
} from '@quantillion/shared';
import type { SnapshotExtras } from './types';

/**
 * The browser's view of a run. Every field is copied by name, so ids of answers, prompt ids of rounds not started
 * and other players' tallies cannot slip through. Pass a settled run.
 */
export function toSnapshot(run: RunRecord, now: number, extras: SnapshotExtras): RunSnapshot {
  const openIndex = run.rounds.findIndex((r) => r.status === 'open');
  const pendingIndex = run.rounds.findIndex((r) => r.status === 'pending');
  const open = run.rounds[openIndex];
  const finished = openIndex < 0 && pendingIndex < 0;

  let phase: RunPhase = finished ? 'finished' : 'idle';
  if (open) phase = now < open.startsAt! ? 'countdown' : 'answering';

  const percentile = extras.percentile ?? null;
  const showPercentile =
    finished && run.mode === 'daily' && percentile !== null && percentile.sample >= PERCENTILE_MIN_SAMPLE;

  return {
    runId: run.runId,
    mode: run.mode,
    dayId: run.dayId,
    sheetNo: run.sheetNo,
    phase,
    roundIndex: open ? openIndex : finished ? run.rounds.length : pendingIndex,
    rounds: run.rounds.map((r, index) => ({
      index,
      status: r.status,
      prompt: r.prompt,
      result: r.result && resultView(r.result, run.mode, extras.tallies?.get(r.promptId)),
    })),
    total: run.total,
    rank: finished ? rankFor(run.total).id : null,
    current: open ? currentView(open, openIndex, extras.maxAttempts) : null,
    percentile: showPercentile ? percentile : null,
    createdAt: run.createdAt,
    finishedAt: run.finishedAt,
    serverNow: now,
  };
}

/**
 * Standing of a finished daily run. The histogram may be a few seconds old: if it has no run with this total,
 * this run is not in it yet and is added to the sample.
 */
export function percentileOf(total: number, hist: ScoreHistogram): Percentile {
  let below = 0;
  for (const [bucket, count] of Object.entries(hist.buckets)) {
    if (Number(bucket) < total) below += count;
  }
  const counted = (hist.buckets[String(total)] ?? 0) > 0;
  return { below, sample: hist.total + (counted ? 0 : 1) };
}

function currentView(round: RoundRecord, index: number, maxAttempts: number): CurrentRound {
  return {
    index,
    startsAt: round.startsAt!,
    deadlineAt: round.deadlineAt!,
    attemptsLeft: Math.max(0, maxAttempts - round.attempts),
    suggestion: round.suggestion && { id: round.suggestion.id, display: round.suggestion.display },
  };
}

function resultView(r: StoredResult, mode: RunMode, tallies: PromptTallies | undefined): RoundResult {
  const tally = tallyView(r.answerId, mode, tallies);
  return {
    tier: r.tier,
    profit: r.profit,
    reason: r.reason,
    answer: r.display === null ? null : { display: r.display, ...(r.fact !== null && { fact: r.fact }) },
    typed: r.typed,
    viaSuggestion: r.viaSuggestion,
    elapsedMs: r.elapsedMs,
    attempts: r.attempts,
    seed: r.seed,
    ...(tally && { tally }),
  };
}

function tallyView(answerId: string | null, mode: RunMode, tallies?: PromptTallies): TallyView | null {
  if (answerId === null || !tallies || tallies.total < TALLY_MIN_SAMPLE) return null;
  const cached = Object.hasOwn(tallies.counts, answerId) ? tallies.counts[answerId]! : 0;
  // A daily player named this answer, even if the cached figures do not show it yet.
  const count = mode === 'daily' ? Math.max(cached, 1) : cached;
  return { count, total: mode === 'daily' ? Math.max(tallies.total, count) : tallies.total };
}
