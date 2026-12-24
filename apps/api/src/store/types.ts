import type { Effect, PromptTallies, RunRecord, ScoreHistogram } from '@quantillion/shared';

export interface GuestMeta {
  practiceRunId: string | null;
  lastPracticePromptIds: string[];
}
export interface Store {
  getRun(guestId: string, runId: string): Promise<RunRecord | null>;
  /** Stores a new run. false if a run with that id already exists for the guest (nothing is written). */
  createRun(run: RunRecord): Promise<boolean>;
  /** Writes run with version = expectedVersion + 1, only if the stored version equals expectedVersion. false = conflict, nothing written. The engine never changes `version`. */
  commitRun(run: RunRecord, expectedVersion: number): Promise<boolean>;
  getGuestMeta(guestId: string): Promise<GuestMeta>;
  putGuestMeta(guestId: string, meta: GuestMeta): Promise<void>;
  /** Atomic counters. Never throws to the caller for a counter failure: log and continue. */
  applyEffects(effects: Effect[]): Promise<void>;
  getTallies(promptId: string): Promise<PromptTallies>;
  getHistogram(dayId: string): Promise<ScoreHistogram>;
}
