/** In-process Store. Browser-safe: it also runs inside the standalone build. */
import {
  type Effect,
  isTierId,
  type PromptTallies,
  ROUNDS,
  type RunRecord,
  type ScoreHistogram,
} from '@quantillion/shared';
import type { GuestMeta, Store } from './types';

/** Plain JSON, so it can be kept in localStorage. */
export interface MemorySnapshot {
  v: 3;
  runs: RunRecord[];
  meta: Record<string, GuestMeta>;
  tallies: Record<string, PromptTallies>;
  histograms: Record<string, ScoreHistogram>;
}

interface Counter {
  total: number;
  counts: Map<string, number>;
}

const runKey = (guestId: string, runId: string) => JSON.stringify([guestId, runId]);

function bump(map: Map<string, Counter>, id: string, key: string | null): void {
  const c = map.get(id) ?? { total: 0, counts: new Map<string, number>() };
  c.total += 1;
  if (key !== null) c.counts.set(key, (c.counts.get(key) ?? 0) + 1);
  map.set(id, c);
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const isNumber = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

/** A round with everything the game reads from it in the state it claims to be in. */
function isRound(r: unknown): boolean {
  if (!isObject(r) || typeof r.promptId !== 'string' || !isNumber(r.attempts)) return false;
  if (r.status === 'pending') return true;
  if (!isObject(r.prompt)) return false;
  if (r.status === 'open') return isNumber(r.startsAt) && isNumber(r.deadlineAt);
  return r.status === 'done' && isObject(r.result) && isTierId(r.result.tier) && isNumber(r.result.profit);
}

/** A saved run can have been edited or half written: one that would break the game is not read at all. */
const isRun = (r: unknown): boolean =>
  isObject(r) &&
  typeof r.guestId === 'string' &&
  typeof r.runId === 'string' &&
  typeof r.dayId === 'string' &&
  (r.mode === 'daily' || r.mode === 'practice') &&
  isNumber(r.total) &&
  isNumber(r.version) &&
  Array.isArray(r.rounds) &&
  r.rounds.length === ROUNDS &&
  r.rounds.every(isRound);

export class MemoryStore implements Store {
  private runs = new Map<string, RunRecord>();
  private meta = new Map<string, GuestMeta>();
  private tallies = new Map<string, Counter>();
  private histograms = new Map<string, Counter>();
  private readonly log: (event: Record<string, unknown>) => void;

  constructor(options: { log?: (event: Record<string, unknown>) => void } = {}) {
    this.log = options.log ?? (() => {});
  }

  async getRun(guestId: string, runId: string): Promise<RunRecord | null> {
    const run = this.runs.get(runKey(guestId, runId));
    return run ? structuredClone(run) : null;
  }

  async createRun(run: RunRecord): Promise<boolean> {
    const key = runKey(run.guestId, run.runId);
    if (this.runs.has(key)) return false;
    this.runs.set(key, structuredClone(run));
    return true;
  }

  async commitRun(run: RunRecord, expectedVersion: number): Promise<boolean> {
    // No await between the check and the write: that is what makes it atomic.
    const key = runKey(run.guestId, run.runId);
    if (this.runs.get(key)?.version !== expectedVersion) return false;
    this.runs.set(key, structuredClone({ ...run, version: expectedVersion + 1 }));
    return true;
  }

  async getGuestMeta(guestId: string): Promise<GuestMeta> {
    return structuredClone(this.meta.get(guestId) ?? { practiceRunId: null, lastPracticePromptIds: [] });
  }

  async putGuestMeta(guestId: string, meta: GuestMeta): Promise<void> {
    this.meta.set(guestId, structuredClone(meta));
  }

  async applyEffects(effects: Effect[]): Promise<void> {
    for (const e of effects) {
      if (e.type === 'tally') bump(this.tallies, e.promptId, e.answerId);
      else if (e.type === 'finish') bump(this.histograms, e.dayId, String(e.total));
      else {
        try {
          this.log({ evt: 'reject', promptId: e.promptId, norm: e.norm });
        } catch {
          // A logger failure must not fail the request.
        }
      }
    }
  }

  async getTallies(promptId: string): Promise<PromptTallies> {
    const c = this.tallies.get(promptId);
    return { total: c?.total ?? 0, counts: Object.fromEntries(c?.counts ?? []) };
  }

  async getHistogram(dayId: string): Promise<ScoreHistogram> {
    const c = this.histograms.get(dayId);
    return { total: c?.total ?? 0, buckets: Object.fromEntries(c?.counts ?? []) };
  }

  /** Empties the store. */
  clear(): void {
    this.runs.clear();
    this.meta.clear();
    this.tallies.clear();
    this.histograms.clear();
  }

  exportSnapshot(): MemorySnapshot {
    return structuredClone({
      v: 3,
      runs: [...this.runs.values()],
      meta: Object.fromEntries(this.meta),
      tallies: Object.fromEntries(
        [...this.tallies].map(([id, c]) => [id, { total: c.total, counts: Object.fromEntries(c.counts) }]),
      ),
      histograms: Object.fromEntries(
        [...this.histograms].map(([id, c]) => [id, { total: c.total, buckets: Object.fromEntries(c.counts) }]),
      ),
    });
  }

  /**
   * Replaces the contents with a snapshot (typically `JSON.parse` of saved text).
   * Returns false, leaving the store unchanged, if it is not a readable v3 snapshot.
   */
  importSnapshot(snapshot: unknown): boolean {
    if (!isObject(snapshot) || snapshot.v !== 3) return false;
    const { runs, meta, tallies, histograms } = snapshot;
    if (!Array.isArray(runs) || !isObject(meta) || !isObject(tallies) || !isObject(histograms)) return false;
    try {
      const s = structuredClone(snapshot) as unknown as MemorySnapshot;
      const nextRuns = new Map(
        s.runs.map((r) => {
          if (!isRun(r)) throw new Error('bad run');
          return [runKey(r.guestId, r.runId), r];
        }),
      );
      const nextMeta = new Map(Object.entries(s.meta));
      const nextTallies = new Map(
        Object.entries(s.tallies).map(([id, t]) => [id, { total: t.total, counts: new Map(Object.entries(t.counts)) }]),
      );
      const nextHistograms = new Map(
        Object.entries(s.histograms).map(([id, h]) => [
          id,
          { total: h.total, counts: new Map(Object.entries(h.buckets)) },
        ]),
      );
      this.runs = nextRuns;
      this.meta = nextMeta;
      this.tallies = nextTallies;
      this.histograms = nextHistograms;
      return true;
    } catch {
      return false;
    }
  }
}
