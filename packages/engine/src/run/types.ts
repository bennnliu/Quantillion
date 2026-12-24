import type { Effect, ErrorCode, Percentile, PromptTallies, RunConfig, RunRecord } from '@quantillion/shared';
import type { PromptIndex } from '../match/types';

export class RunError extends Error {
  constructor(
    public code: Extract<ErrorCode, 'ROUND_NOT_AVAILABLE' | 'ROUND_NOT_OPEN' | 'RUN_NOT_FINISHED' | 'BAD_REQUEST'>,
    message: string,
  ) {
    super(message);
  }
}
export interface Transition {
  run: RunRecord;
  effects: Effect[];
  changed: boolean;
}
export interface SubmitDeps {
  cfg: RunConfig;
  /** Index for the round's prompt. */
  index: PromptIndex;
  /** Returns a new unguessable id (suggestion ids). */
  newId: () => string;
}
export interface SnapshotExtras {
  maxAttempts: number;
  /** promptId -> tallies, for prompts whose total >= TALLY_MIN_SAMPLE. */
  tallies?: Map<string, PromptTallies>;
  percentile?: Percentile | null;
}
