import { describe, expect, it } from 'vitest';
import { describeStoreConformance, sampleRun } from './conformance';
import { MemoryStore } from './memory';

const store = new MemoryStore();
describeStoreConformance('memory', () => store);

describe('MemoryStore', () => {
  async function filled() {
    const s = new MemoryStore();
    const run = sampleRun();
    await s.createRun(run);
    await s.putGuestMeta(run.guestId, { practiceRunId: 'p-1', lastPracticePromptIds: ['a'] });
    await s.applyEffects([
      { type: 'tally', promptId: 'q', answerId: 'constructor' },
      { type: 'finish', dayId: '2026-12-24', total: 850 },
    ]);
    return { s, run };
  }

  it('restores a snapshot that went through JSON', async () => {
    const { s, run } = await filled();
    const restored = new MemoryStore();
    expect(restored.importSnapshot(JSON.parse(JSON.stringify(s.exportSnapshot())))).toBe(true);
    expect(await restored.getRun(run.guestId, run.runId)).toEqual(run);
    expect(await restored.getGuestMeta(run.guestId)).toEqual({ practiceRunId: 'p-1', lastPracticePromptIds: ['a'] });
    expect(await restored.getTallies('q')).toEqual({ total: 1, counts: { constructor: 1 } });
    expect(await restored.getHistogram('2026-12-24')).toEqual({ total: 1, buckets: { '850': 1 } });
    expect(await restored.commitRun(run, 1)).toBe(true);
  });

  it('keeps its contents when the snapshot is unreadable', async () => {
    const { s, run } = await filled();
    const bad = [
      null,
      'x',
      [],
      {},
      // Previews with other units or tier ids.
      { v: 1, runs: [], meta: {}, tallies: {}, histograms: {} },
      { v: 2, runs: [], meta: {}, tallies: {}, histograms: {} },
      { v: 3, runs: [null], meta: {}, tallies: {}, histograms: {} },
      { v: 3, runs: [], meta: {}, tallies: { q: null }, histograms: {} },
    ];
    for (const snapshot of bad) expect(s.importSnapshot(snapshot)).toBe(false);
    expect(await s.getRun(run.guestId, run.runId)).toEqual(run);
  });

  it('refuses a run that was edited into a shape the game cannot read', async () => {
    const { s, run } = await filled();
    const done = { ...run.rounds[0]!, status: 'done', prompt: {}, result: { tier: 'legend', profit: 1 } };
    for (const rounds of [[], Array(7).fill(null), [done, ...run.rounds.slice(1)]]) {
      const snapshot = { ...s.exportSnapshot(), runs: [{ ...run, rounds }] };
      expect(s.importSnapshot(snapshot)).toBe(false);
    }
    expect(await s.getRun(run.guestId, run.runId)).toEqual(run);
  });

  it('empties on clear', async () => {
    const { s, run } = await filled();
    s.clear();
    expect(await s.getRun(run.guestId, run.runId)).toBeNull();
    expect((await s.getTallies('q')).total).toBe(0);
  });

  it('logs rejects without identity and survives a failing logger', async () => {
    const events: unknown[] = [];
    await new MemoryStore({ log: (e) => events.push(e) }).applyEffects([
      { type: 'reject', promptId: 'q', norm: 'zzz' },
    ]);
    expect(events).toEqual([{ evt: 'reject', promptId: 'q', norm: 'zzz' }]);
    const failing = new MemoryStore({
      log: () => {
        throw new Error('no');
      },
    });
    await expect(failing.applyEffects([{ type: 'reject', promptId: 'q', norm: 'z' }])).resolves.toBeUndefined();
  });
});
