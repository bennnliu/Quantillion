/** The behaviour every Store must have. Run by memory.test.ts and dynamo.test.ts. */
import { type Effect, type RunRecord, ROUNDS } from '@quantillion/shared';
import { describe, expect, it } from 'vitest';
import type { Store } from './types';

let serial = 0;
/** Unique per call, so tests can share one table. */
const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(serial++).toString(36)}`;

export function sampleRun(overrides: Partial<RunRecord> = {}): RunRecord {
  const createdAt = Date.now();
  return {
    runId: 'd-2026-12-24',
    guestId: uid('guest'),
    mode: 'daily',
    dayId: '2026-12-24',
    sheetNo: 1,
    rounds: Array.from({ length: ROUNDS }, (_, i) => ({
      promptId: `prompt-${i}`,
      status: 'pending' as const,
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
    createdAt,
    updatedAt: createdAt,
    finishedAt: null,
    version: 1,
    ...overrides,
  };
}

export function describeStoreConformance(name: string, getStore: () => Store): void {
  describe(`Store conformance: ${name}`, () => {
    describe('runs', () => {
      it('returns null for a run that does not exist', async () => {
        expect(await getStore().getRun(uid('guest'), 'd-2026-12-24')).toBeNull();
      });

      it('round-trips a record, nulls and nesting included', async () => {
        const run = sampleRun();
        run.rounds[0]!.status = 'open';
        run.rounds[0]!.suggestion = { id: 's1', answerId: 'a1', display: 'Señor “A” 🚀' };
        expect(await getStore().createRun(run)).toBe(true);
        expect(await getStore().getRun(run.guestId, run.runId)).toEqual(run);
      });

      it('does not overwrite an existing run', async () => {
        const run = sampleRun();
        await getStore().createRun(run);
        expect(await getStore().createRun({ ...run, total: 99 })).toBe(false);
        expect((await getStore().getRun(run.guestId, run.runId))?.total).toBe(0);
      });

      it('keeps guests and run ids apart', async () => {
        const a = sampleRun();
        const b = sampleRun({ total: 10 });
        const c = sampleRun({ guestId: a.guestId, runId: 'p-xyz', mode: 'practice', total: 20 });
        for (const r of [a, b, c]) expect(await getStore().createRun(r)).toBe(true);
        expect((await getStore().getRun(a.guestId, a.runId))?.total).toBe(0);
        expect((await getStore().getRun(b.guestId, b.runId))?.total).toBe(10);
        expect((await getStore().getRun(c.guestId, c.runId))?.total).toBe(20);
      });

      it('commits on the expected version and increments it', async () => {
        const run = sampleRun();
        await getStore().createRun(run);
        expect(await getStore().commitRun({ ...run, total: 30 }, 1)).toBe(true);
        expect(await getStore().getRun(run.guestId, run.runId)).toEqual({ ...run, total: 30, version: 2 });
        expect(await getStore().commitRun({ ...run, total: 60 }, 2)).toBe(true);
        expect((await getStore().getRun(run.guestId, run.runId))?.version).toBe(3);
      });

      it('refuses a stale or future version and writes nothing', async () => {
        const run = sampleRun();
        await getStore().createRun(run);
        await getStore().commitRun({ ...run, total: 30 }, 1);
        expect(await getStore().commitRun({ ...run, total: 60 }, 1)).toBe(false);
        expect(await getStore().commitRun({ ...run, total: 60 }, 9)).toBe(false);
        expect(await getStore().getRun(run.guestId, run.runId)).toMatchObject({ total: 30, version: 2 });
      });

      it('refuses to commit a run that was never created', async () => {
        const run = sampleRun();
        expect(await getStore().commitRun(run, 1)).toBe(false);
        expect(await getStore().getRun(run.guestId, run.runId)).toBeNull();
      });

      it('does not share objects with the caller', async () => {
        const run = sampleRun();
        await getStore().createRun(run);
        run.rounds[0]!.attempts = 5;
        const read = (await getStore().getRun(run.guestId, run.runId))!;
        read.rounds[0]!.attempts = 7;
        expect((await getStore().getRun(run.guestId, run.runId))!.rounds[0]!.attempts).toBe(0);
      });

      it('lets exactly one of 20 parallel creates win', async () => {
        const run = sampleRun();
        const results = await Promise.all(
          Array.from({ length: 20 }, (_, i) => getStore().createRun({ ...run, total: i })),
        );
        expect(results.filter(Boolean)).toHaveLength(1);
        expect((await getStore().getRun(run.guestId, run.runId))?.total).toBe(results.indexOf(true));
      });

      it('lets exactly one of 20 parallel commits win', async () => {
        const run = sampleRun();
        await getStore().createRun(run);
        const results = await Promise.all(
          Array.from({ length: 20 }, (_, i) => getStore().commitRun({ ...run, total: i }, 1)),
        );
        expect(results.filter(Boolean)).toHaveLength(1);
        expect(await getStore().getRun(run.guestId, run.runId)).toMatchObject({
          total: results.indexOf(true),
          version: 2,
        });
      });
    });

    describe('guest meta', () => {
      it('has an empty default', async () => {
        expect(await getStore().getGuestMeta(uid('guest'))).toEqual({ practiceRunId: null, lastPracticePromptIds: [] });
      });

      it('is replaced by a put', async () => {
        const guest = uid('guest');
        await getStore().putGuestMeta(guest, { practiceRunId: 'p-1', lastPracticePromptIds: ['a', 'b'] });
        expect(await getStore().getGuestMeta(guest)).toEqual({
          practiceRunId: 'p-1',
          lastPracticePromptIds: ['a', 'b'],
        });
        await getStore().putGuestMeta(guest, { practiceRunId: null, lastPracticePromptIds: [] });
        expect(await getStore().getGuestMeta(guest)).toEqual({ practiceRunId: null, lastPracticePromptIds: [] });
      });
    });

    describe('counters', () => {
      it('reads empty when nothing was counted', async () => {
        expect(await getStore().getTallies(uid('prompt'))).toEqual({ total: 0, counts: {} });
        expect(await getStore().getHistogram('1999-01-01')).toEqual({ total: 0, buckets: {} });
      });

      it('tallies answers, counting a no-score in the total only', async () => {
        const promptId = uid('prompt');
        await getStore().applyEffects([
          { type: 'tally', promptId, answerId: 'gold' },
          { type: 'tally', promptId, answerId: 'gold' },
          { type: 'tally', promptId, answerId: 'tin' },
          { type: 'tally', promptId, answerId: null },
        ]);
        expect(await getStore().getTallies(promptId)).toEqual({ total: 4, counts: { gold: 2, tin: 1 } });
      });

      it('buckets finished totals under unpadded keys', async () => {
        const dayId = '2027-03-01';
        const finish = (total: number): Effect => ({ type: 'finish', dayId, total });
        await getStore().applyEffects([finish(0), finish(300), finish(300), finish(7000)]);
        expect(await getStore().getHistogram(dayId)).toEqual({ total: 4, buckets: { '0': 1, '300': 2, '7000': 1 } });
      });

      it('loses no count under parallel writes', async () => {
        const promptId = uid('prompt');
        await Promise.all(
          Array.from({ length: 30 }, () => getStore().applyEffects([{ type: 'tally', promptId, answerId: 'x' }])),
        );
        expect(await getStore().getTallies(promptId)).toEqual({ total: 30, counts: { x: 30 } });
      });

      it('writes nothing for a reject', async () => {
        const promptId = uid('prompt');
        await getStore().applyEffects([{ type: 'reject', promptId, norm: 'zzz' }]);
        expect(await getStore().getTallies(promptId)).toEqual({ total: 0, counts: {} });
      });
    });
  });
}
