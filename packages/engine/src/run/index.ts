// Placeholder owned by task E2: replace with the implementation, keeping these signatures.
import type {
  AnswerRequest, AttemptOutcome, Percentile, PromptData, RunConfig, RunMode, RunRecord, RunSnapshot, ScoreHistogram,
} from '@quantillion/shared';
import type { SnapshotExtras, SubmitDeps, Transition } from './types';

export * from './types';

export function createRun(a: { runId: string; guestId: string; mode: RunMode; dayId: string; sheetNo: number | null; promptIds: string[]; now: number }): RunRecord {
  throw new Error('createRun: not implemented (task E2)');
}

export function settle(run: RunRecord, now: number, cfg: RunConfig): Transition {
  throw new Error('settle: not implemented (task E2)');
}

export function startRound(run: RunRecord, n: number, prompt: PromptData, now: number, cfg: RunConfig): Transition {
  throw new Error('startRound: not implemented (task E2)');
}

export function submitAnswer(run: RunRecord, n: number, req: AnswerRequest, now: number, deps: SubmitDeps): Transition & { outcome: AttemptOutcome } {
  throw new Error('submitAnswer: not implemented (task E2)');
}

export function closeRound(run: RunRecord, n: number, now: number, cfg: RunConfig): Transition {
  throw new Error('closeRound: not implemented (task E2)');
}

export function toSnapshot(run: RunRecord, now: number, extras: SnapshotExtras): RunSnapshot {
  throw new Error('toSnapshot: not implemented (task E2)');
}

export function percentileOf(total: number, hist: ScoreHistogram): Percentile {
  throw new Error('percentileOf: not implemented (task E2)');
}
