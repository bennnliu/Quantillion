import { percentileOf, RunError, settle, type Transition, toSnapshot } from '@quantillion/engine';
import type { PromptTallies, RunRecord, RunSnapshot } from '@quantillion/shared';
import type { AppDeps } from '../app';
import { ApiFault } from '../http/errors';
import { createFigures, type Figures } from './figures';

const MAX_COMMIT_ATTEMPTS = 4;

/** The engine refused a transition. `run` is the settled (and stored) run it was refused on. */
export class Refusal extends Error {
  constructor(
    readonly reason: RunError,
    readonly run: RunRecord,
  ) {
    super(reason.message);
  }
}

export interface Service {
  figures: Figures;
  /**
   * Settles the stored run, applies `step` and stores the result, starting over if another request got there first.
   * Counters are applied only after a write that won. Throws NOT_FOUND, CONFLICT or Refusal.
   */
  update<T extends Transition>(guestId: string, runId: string, now: number, step: (run: RunRecord) => T): Promise<T>;
  /** The settled run, or null if this guest has no such run. */
  load(guestId: string, runId: string, now: number): Promise<RunRecord | null>;
  view(run: RunRecord, now: number): Promise<RunSnapshot>;
  /** What the client is told about a refusal. */
  refused(refusal: Refusal, now: number): Promise<ApiFault>;
}

export function createService(deps: AppDeps): Service {
  const { store, config } = deps;
  const figures = createFigures(deps);

  const update: Service['update'] = async (guestId, runId, now, step) => {
    for (let attempt = 0; attempt < MAX_COMMIT_ATTEMPTS; attempt++) {
      const stored = await store.getRun(guestId, runId);
      if (!stored) throw new ApiFault('NOT_FOUND', 'There is no such run.');
      const settled = settle(stored, now, config);
      let next: ReturnType<typeof step> | null = null;
      let refusal: Refusal | null = null;
      try {
        next = step(settled.run);
      } catch (error) {
        if (!(error instanceof RunError)) throw error;
        refusal = new Refusal(error, settled.run);
      }
      // A refused step can still leave a settled round to store.
      if (settled.changed || next?.changed) {
        if (!(await store.commitRun(next?.run ?? settled.run, stored.version))) continue;
        await store.applyEffects([...settled.effects, ...(next?.effects ?? [])]);
      }
      if (next) return next;
      throw refusal;
    }
    throw new ApiFault('CONFLICT', 'The run is changing too fast. Try again.');
  };

  const load: Service['load'] = async (guestId, runId, now) => {
    try {
      return (await update(guestId, runId, now, (run) => ({ run, effects: [], changed: false }))).run;
    } catch (error) {
      if (error instanceof ApiFault && error.code === 'NOT_FOUND') return null;
      throw error;
    }
  };

  const view: Service['view'] = async (run, now) => {
    const answered = [...new Set(run.rounds.filter((r) => r.result?.answerId).map((r) => r.promptId))];
    const [tallies, histogram] = await Promise.all([
      Promise.all(answered.map(async (id) => [id, await figures.tallies(id)] as const)),
      run.mode === 'daily' && run.finishedAt !== null ? figures.histogram(run.dayId) : null,
    ]);
    return toSnapshot(run, now, {
      maxAttempts: config.maxAttempts,
      tallies: new Map(tallies.filter((entry): entry is readonly [string, PromptTallies] => entry[1] !== null)),
      percentile: histogram && percentileOf(run.total, histogram),
    });
  };

  return {
    figures,
    update,
    load,
    view,
    async refused({ reason, run }, now) {
      const withRun = reason.code === 'ROUND_NOT_AVAILABLE' || reason.code === 'ROUND_NOT_OPEN';
      return new ApiFault(reason.code, reason.message, withRun ? await view(run, now) : undefined);
    },
  };
}
