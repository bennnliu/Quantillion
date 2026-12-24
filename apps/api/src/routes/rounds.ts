import { closeRound, type PromptIndex, RunError, startRound, submitAnswer, type Transition } from '@quantillion/engine';
import {
  type AnswerRequest,
  AnswerRequestSchema,
  type AnswerResponse,
  type AttemptOutcome,
  type PromptData,
  type RunRecord,
} from '@quantillion/shared';
import { Hono } from 'hono';
import type { AppDeps } from '../app';
import type { Guests } from '../auth/guest';
import { ApiFault } from '../http/errors';
import { EmptyBodySchema, readBody, roundParam, runIdParam } from '../http/input';
import { Refusal, type Service } from './service';
import { buildSheet } from './sheet';

export function roundRoutes(deps: AppDeps, service: Service, guests: Guests): Hono {
  const { content, config } = deps;

  const promptOf = (run: RunRecord, n: number): PromptData => available(content.prompt(run.rounds[n]!.promptId));
  const indexOf = (run: RunRecord, n: number): PromptIndex => available(content.index(run.rounds[n]!.promptId));

  /** Applies one round transition and returns the run as the client sees it. */
  async function advance(guestId: string, runId: string, now: number, step: (run: RunRecord) => Transition) {
    try {
      const { run } = await service.update(guestId, runId, now, step);
      return await service.view(run, now);
    } catch (error) {
      throw error instanceof Refusal ? await service.refused(error, now) : error;
    }
  }

  async function answer(
    guestId: string,
    runId: string,
    n: number,
    req: AnswerRequest,
    now: number,
  ): Promise<AnswerResponse> {
    let run: RunRecord;
    let outcome: AttemptOutcome;
    try {
      ({ run, outcome } = await service.update(guestId, runId, now, (settled) => {
        // What was in the box at zero, half typed perhaps. Before zero it is not an answer yet.
        if (req.final) refuseEarly(settled, n, now);
        return submitAnswer(settled, n, req, now, {
          cfg: config,
          index: indexOf(settled, n),
          newId: () => deps.newId(),
        });
      }));
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      // The clock beat this answer: not an error for the player, the round simply closed.
      if (error.run.rounds[n]!.result?.reason !== 'timeout') throw await service.refused(error, now);
      run = error.run;
      outcome = { status: 'late' };
    }
    if (outcome.status === 'accepted' || outcome.status === 'late') {
      const view = await service.view(run, now);
      return { status: outcome.status, result: view.rounds[n]!.result!, run: view, serverNow: now };
    }
    if (outcome.status === 'locked') return { status: 'locked', attemptsLeft: 0, serverNow: now };
    const attemptsLeft = Math.max(0, config.maxAttempts - run.rounds[n]!.attempts);
    return { ...outcome, attemptsLeft, serverNow: now };
  }

  // The clock is read after the body has arrived: a slowly sent body must not buy time.
  return new Hono()
    .post('/runs/:runId/rounds/:n/start', async (c) => {
      const guestId = await guests.require(c);
      const [runId, n] = [runIdParam(c), roundParam(c)];
      await readBody(c, EmptyBodySchema);
      const now = deps.now();
      return c.json(await advance(guestId, runId, now, (run) => startRound(run, n, promptOf(run, n), now, config)));
    })
    .post('/runs/:runId/rounds/:n/answer', async (c) => {
      const guestId = await guests.require(c);
      const [runId, n] = [runIdParam(c), roundParam(c)];
      const req = await readBody(c, AnswerRequestSchema);
      return c.json(await answer(guestId, runId, n, req, deps.now()));
    })
    .post('/runs/:runId/rounds/:n/close', async (c) => {
      const guestId = await guests.require(c);
      const [runId, n] = [runIdParam(c), roundParam(c)];
      await readBody(c, EmptyBodySchema);
      const now = deps.now();
      return c.json(
        await advance(guestId, runId, now, (run) => {
          refuseEarly(run, n, now);
          return closeRound(run, n, now, config);
        }),
      );
    })
    .get('/runs/:runId/rounds/:n/sheet', async (c) => {
      const guestId = await guests.require(c);
      const [runId, n] = [runIdParam(c), roundParam(c)];
      const now = deps.now();
      const run = await service.load(guestId, runId, now);
      if (!run) throw new ApiFault('NOT_FOUND', 'There is no such run.');
      if (run.finishedAt === null) throw new ApiFault('RUN_NOT_FINISHED', 'Finish the sheet to see every answer.');
      const prompt = promptOf(run, n);
      return c.json(buildSheet(run, n, prompt, await service.figures.tallies(prompt.id), now));
    });
}

/**
 * A browser with a wrong clock may believe that the time is up. Only the server's clock ends a round: the refusal
 * carries the run, so the browser can go on with the time that is really left.
 */
function refuseEarly(run: RunRecord, n: number, now: number): void {
  const round = run.rounds[n]!;
  if (round.status === 'open' && now < round.deadlineAt!) {
    throw new RunError('ROUND_NOT_AVAILABLE', 'The clock of this round is still running.');
  }
}

function available<T>(value: T | undefined): T {
  if (value === undefined) throw new ApiFault('UNAVAILABLE', 'This prompt is not available right now.');
  return value;
}
