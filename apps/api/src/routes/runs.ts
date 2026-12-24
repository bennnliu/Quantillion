import { createRun } from '@quantillion/engine';
import { CreateRunRequestSchema, dayIdFor, type RunRecord, sheetNoFor } from '@quantillion/shared';
import { Hono } from 'hono';
import type { AppDeps } from '../app';
import type { Guests } from '../auth/guest';
import { ApiFault } from '../http/errors';
import { readBody, runIdParam } from '../http/input';
import type { Service } from './service';

export function runRoutes(deps: AppDeps, service: Service, guests: Guests): Hono {
  const { store, content } = deps;

  /** The guest's run for the day, created unless it exists. */
  async function daily(guestId: string, now: number): Promise<{ run: RunRecord; created: boolean }> {
    const dayId = dayIdFor(now);
    const sheetNo = sheetNoFor(dayId);
    const promptIds = content.dailyPromptIds(sheetNo);
    const run = createRun({ runId: `d-${dayId}`, guestId, mode: 'daily', dayId, sheetNo, promptIds, now });
    if (await store.createRun(run)) return { run, created: true };
    const existing = await service.load(guestId, run.runId, now);
    if (!existing) throw new Error('The daily run exists but cannot be read.');
    return { run: existing, created: false };
  }

  async function practice(guestId: string, now: number): Promise<RunRecord> {
    const dayId = dayIdFor(now);
    const today = await service.load(guestId, `d-${dayId}`, now);
    if (!today || today.finishedAt === null) {
      throw new ApiFault('DAILY_NOT_FINISHED', "Practice opens when today's sheet is finished.");
    }
    const { lastPracticePromptIds } = await store.getGuestMeta(guestId);
    const avoid = new Set([...today.rounds.map((r) => r.promptId), ...lastPracticePromptIds]);
    const promptIds = content.practicePromptIds(avoid, deps.random);
    const runId = `p-${deps.newId(16)}`;
    const run = createRun({ runId, guestId, mode: 'practice', dayId, sheetNo: null, promptIds, now });
    if (!(await store.createRun(run))) throw new Error('Practice run id already in use.');
    await store.putGuestMeta(guestId, { practiceRunId: runId, lastPracticePromptIds: promptIds });
    return run;
  }

  return new Hono()
    .post('/runs', async (c) => {
      const guestId = await guests.require(c);
      const { mode } = await readBody(c, CreateRunRequestSchema);
      const now = deps.now();
      if (mode === 'practice') return c.json(await service.view(await practice(guestId, now), now), 201);
      const { run, created } = await daily(guestId, now);
      return c.json(await service.view(run, now), created ? 201 : 200);
    })
    .get('/runs/:runId', async (c) => {
      const guestId = await guests.require(c);
      const runId = runIdParam(c);
      const now = deps.now();
      const run = await service.load(guestId, runId, now);
      if (!run) throw new ApiFault('NOT_FOUND', 'There is no such run.');
      return c.json(await service.view(run, now));
    });
}
