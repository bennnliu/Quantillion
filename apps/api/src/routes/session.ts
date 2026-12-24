import { dayIdFor, MAX_ANSWER_CHARS, nextResetAt, ROUNDS, type SessionResponse, sheetNoFor } from '@quantillion/shared';
import { Hono } from 'hono';
import type { AppDeps } from '../app';
import type { Guests } from '../auth/guest';
import type { Service } from './service';

export function sessionRoute({ store, config, now: clock }: AppDeps, service: Service, guests: Guests): Hono {
  return new Hono().get('/session', async (c) => {
    const { guestId, isNew } = await guests.ensure(c);
    const now = clock();
    const dayId = dayIdFor(now);

    const daily = async () => {
      const run = await service.load(guestId, `d-${dayId}`, now);
      return run && service.view(run, now);
    };
    const practice = async () => {
      const { practiceRunId } = await store.getGuestMeta(guestId);
      const run = practiceRunId && (await service.load(guestId, practiceRunId, now));
      return run && run.finishedAt === null ? service.view(run, now) : null;
    };
    const [dailyView, practiceView] = isNew ? [null, null] : await Promise.all([daily(), practice()]);

    return c.json({
      serverNow: now,
      day: { dayId, sheetNo: sheetNoFor(dayId), resetsAt: nextResetAt(now) },
      config: {
        rounds: ROUNDS,
        roundMs: config.roundMs,
        countdownMs: config.countdownMs,
        maxAnswerChars: MAX_ANSWER_CHARS,
        standalone: config.standalone,
        version: config.version,
      },
      daily: dailyView,
      practice: practiceView,
    } satisfies SessionResponse);
  });
}
