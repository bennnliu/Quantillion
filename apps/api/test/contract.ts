/** The API contract (PLAN-qa.md §1). `core` runs on every store, `full` on the memory store with each content bundle. */
import {
  type AnswerResponse,
  type ContentBundle,
  MAX_ATTEMPTS_PER_ROUND,
  type RunSnapshot,
  TIERS,
  TIER_IDS,
} from '@quantillion/shared';
import { describe, expect, it } from 'vitest';
import type { Store } from '../src/store/types';
import {
  attemptId,
  COUNTDOWN_MS,
  createWorld,
  DAY_MS,
  GRACE_MS,
  goToSheetWith,
  NONSENSE,
  NOON,
  newPlayer,
  openRound,
  playRounds,
  timeOut,
  ROUND_MS,
  todaysPrompts,
  typoFor,
} from './harness';
import { expectNoLeak } from './leak';

type Accepted = Extract<AnswerResponse, { status: 'accepted' }>;

export function describeCore(name: string, bundle: ContentBundle, makeStore?: () => Store): void {
  // DynamoDB keeps its table between tests, so counters are read as differences.
  const world = () => createWorld(bundle, { store: makeStore?.() });

  describe(`core flows: ${name}`, () => {
    it('plays a daily run from the first visit to the full answer sheets', async () => {
      const w = world();
      const guest = w.guest();
      const session = await guest.session();
      expect(session).toMatchObject({
        serverNow: NOON,
        day: { dayId: '2026-12-24', sheetNo: 1, resetsAt: Date.UTC(2026, 11, 25, 5) },
        config: { rounds: 7, roundMs: ROUND_MS, countdownMs: COUNTDOWN_MS, maxAnswerChars: 60, standalone: false },
        daily: null,
        practice: null,
      });
      const created = await guest.create('daily');
      expect(created.status).toBe(201);
      expect(created.body).toMatchObject({ runId: 'd-2026-12-24', phase: 'idle', roundIndex: 0, sheetNo: 1, total: 0 });
      const { runId } = created.body;
      const prompts = todaysPrompts(w);
      const before = await Promise.all(prompts.map((p) => w.store.getTallies(p.id)));
      const histogramBefore = await w.store.getHistogram('2026-12-24');

      // Every tier once, from the jackpot down; the last round ends without an answer.
      const tiers = [...TIER_IDS].reverse();
      const answers = prompts.map((p, n) => p.answers.find((a) => a.tier === tiers[n]) ?? null);
      let expected = 0;
      for (let n = 0; n < 7; n++) {
        const opened = await openRound(w, guest, runId, n);
        expect(opened).toMatchObject({
          phase: 'countdown',
          roundIndex: n,
          current: { index: n, startsAt: w.clock.now, deadlineAt: w.clock.now + ROUND_MS, attemptsLeft: 40 },
        });
        expect(opened.rounds[n]!.prompt!.text).toBe(prompts[n]!.text);
        w.clock.now += 4_000;
        const answer = answers[n];
        if (!answer) {
          expect((await timeOut(w, guest, runId, n)).body.rounds[n]!.result).toMatchObject({
            tier: 'none',
            reason: 'timeout',
          });
          continue;
        }
        const typed = `  ${answer.display.toUpperCase()} `;
        const { body } = await guest.answer(runId, n, typed);
        expected += TIERS[answer.tier].profit;
        expect(body).toMatchObject({
          status: 'accepted',
          result: {
            tier: answer.tier,
            profit: TIERS[answer.tier].profit,
            answer: { display: answer.display },
            typed: typed.trim(),
            elapsedMs: 4_000,
          },
          run: { total: expected },
        });
        expect((body as Accepted).result.answer!.fact).toBe(answer.tier === 'fattail' ? answer.fact : undefined);
      }

      const finished = (await guest.run(runId)).body;
      expect(finished).toMatchObject({
        phase: 'finished',
        roundIndex: 7,
        total: 3000,
        rank: 'contrarian',
        current: null,
      });
      expect(finished.finishedAt).toBe(w.clock.now);
      expect((await guest.session()).daily).toEqual(finished);

      for (let n = 0; n < 7; n++) {
        const prompt = prompts[n]!;
        const { status, body } = await guest.sheet(runId, n);
        expect(status).toBe(200);
        expect(body.answers.map((a) => a.display).sort()).toEqual(prompt.answers.map((a) => a.display).sort());
        expect(body.answers.filter((a) => a.yours).map((a) => a.display)).toEqual(
          answers[n] ? [answers[n]!.display] : [],
        );
        expect(body.answers.filter((a) => a.fact)).toEqual([expect.objectContaining({ tier: 'fattail' })]);
        const orders = body.answers.map((a) => TIERS[a.tier].order);
        expect(orders).toEqual([...orders].sort((a, b) => b - a));
        expect(Object.values(body.tierCounts).reduce((a, b) => a + b)).toBe(prompt.answers.length);
        expect(JSON.stringify(body)).not.toContain('aliases');

        const after = await w.store.getTallies(prompt.id);
        expect(after.total - before[n]!.total).toBe(1);
        const id = answers[n]?.id;
        if (id) expect((after.counts[id] ?? 0) - (before[n]!.counts[id] ?? 0)).toBe(1);
      }
      const histogram = await w.store.getHistogram('2026-12-24');
      expect(histogram.total - histogramBefore.total).toBe(1);
      expect(histogram.buckets['3000']).toBe((histogramBefore.buckets['3000'] ?? 0) + 1);
    });

    it('keeps one daily run per guest and day', async () => {
      const w = world();
      const { guest, runId } = await newPlayer(w);
      const played = await playRounds(w, guest, runId, 0, 1);
      const again = await guest.create('daily');
      expect(again.status).toBe(200);
      expect(again.body).toEqual({ ...played, serverNow: w.clock.now });
      const racers = await Promise.all(Array.from({ length: 10 }, () => guest.create('daily')));
      expect(new Set(racers.map((r) => r.body.runId)).size).toBe(1);
    });

    it('scores one of 20 identical simultaneous answers, once', async () => {
      const w = world();
      const { guest, runId } = await newPlayer(w);
      await openRound(w, guest, runId, 0);
      const [prompt] = todaysPrompts(w);
      const answer = prompt!.answers.find((a) => a.tier === 'edge')!;
      const before = await w.store.getTallies(prompt!.id);
      const same = { attemptId: attemptId() };
      const replies = await Promise.all(Array.from({ length: 20 }, () => guest.answer(runId, 0, answer.display, same)));
      for (const { status, body } of replies) {
        expect(status).toBe(200);
        expect(body).toMatchObject({ status: 'accepted', run: { total: 600 }, result: { attempts: 1 } });
      }
      const after = await w.store.getTallies(prompt!.id);
      expect(after.total - before.total).toBe(1);
      expect(after.counts[answer.id]! - (before.counts[answer.id] ?? 0)).toBe(1);
    });

    it('scores one of 20 different simultaneous answers', async () => {
      const w = world();
      const { guest, runId } = await newPlayer(w);
      await openRound(w, guest, runId, 0);
      const [prompt] = todaysPrompts(w);
      const before = await w.store.getTallies(prompt!.id);
      const replies = await Promise.all(prompt!.answers.slice(0, 20).map((a) => guest.answer(runId, 0, a.display)));
      const winners = replies.filter((r) => r.status === 200);
      expect(winners).toHaveLength(1);
      const winner = winners[0]!.body as Accepted;
      expect(winner.status).toBe('accepted');
      for (const { status, body } of replies.filter((r) => r !== winners[0])) {
        expect(status).toBe(409);
        expect(body).toMatchObject({ error: { code: 'ROUND_NOT_OPEN' }, run: { total: winner.result.profit } });
      }
      expect((await guest.run(runId)).body.total).toBe(winner.result.profit);
      expect((await w.store.getTallies(prompt!.id)).total - before.total).toBe(1);
    });

    it('gives simultaneous start calls one deadline', async () => {
      const w = world();
      const { guest, runId } = await newPlayer(w);
      const replies = await Promise.all(
        Array.from({ length: 10 }, () => {
          w.clock.now += 7;
          return guest.start(runId, 0);
        }),
      );
      expect(replies.map((r) => r.status)).toEqual(replies.map(() => 200));
      expect(new Set(replies.map((r) => r.body.current!.deadlineAt)).size).toBe(1);
    });

    it('opens practice only after the daily, and moves the pointer to the newest sheet', async () => {
      const w = world();
      const { guest, runId } = await newPlayer(w);
      expect(await guest.create('practice')).toMatchObject({
        status: 409,
        body: { error: { code: 'DAILY_NOT_FINISHED' } },
      });
      await playRounds(w, guest, runId, 0, 7);
      const first = await guest.create('practice');
      expect(first.status).toBe(201);
      expect(first.body).toMatchObject({ mode: 'practice', sheetNo: null, phase: 'idle', dayId: '2026-12-24' });
      expect((await guest.session()).practice!.runId).toBe(first.body.runId);
      const second = (await guest.create('practice')).body;
      expect((await guest.session()).practice!.runId).toBe(second.runId);
      expect((await guest.run(first.body.runId)).status).toBe(200);

      const histogram = await w.store.getHistogram('2026-12-24');
      const done = await playRounds(w, guest, second.runId, 0, 7);
      expect(done).toMatchObject({ phase: 'finished', percentile: null });
      expect(await w.store.getHistogram('2026-12-24')).toEqual(histogram);
      expect((await guest.session()).practice).toBeNull();
      expect((await guest.sheet(second.runId, 0)).status).toBe(200);
    });
  });
}

export function describeFull(name: string, bundle: ContentBundle): void {
  const world = () => createWorld(bundle);

  describe(`contract: ${name}`, () => {
    describe('answers', () => {
      it('unknown, and one attempt less', async () => {
        const w = world();
        const { guest, runId } = await newPlayer(w);
        await openRound(w, guest, runId, 0);
        const { body } = await guest.answer(runId, 0, NONSENSE);
        expect(body).toEqual({ status: 'unknown', attemptsLeft: 39, serverNow: w.clock.now });
        expect(w.log).toEqual([{ evt: 'reject', promptId: todaysPrompts(w)[0]!.id, norm: 'zzqxvwkkj' }]);
      });

      it('close, without naming the jackpot', async () => {
        const w = world();
        const n = goToSheetWith(w, (p) => typoFor(w, p, 'close') !== null);
        const { guest, runId } = await newPlayer(w);
        await playRounds(w, guest, runId, 0, n);
        await openRound(w, guest, runId, n);
        const typo = typoFor(w, todaysPrompts(w)[n]!, 'close')!;
        expect((await guest.answer(runId, n, typo)).body).toEqual({
          status: 'close',
          attemptsLeft: 39,
          serverNow: w.clock.now,
        });
      });

      it('suggest, survive a reload, then confirm', async () => {
        const w = world();
        const n = goToSheetWith(w, (p) => typoFor(w, p, 'suggest') !== null);
        const { guest, runId } = await newPlayer(w);
        await playRounds(w, guest, runId, 0, n);
        await openRound(w, guest, runId, n);
        const { body } = await guest.answer(runId, n, typoFor(w, todaysPrompts(w)[n]!, 'suggest')!);
        if (body.status !== 'suggest') throw new Error(`got ${body.status}`);
        expect(body.attemptsLeft).toBe(39);
        expect((await guest.session()).daily!.current!.suggestion).toEqual(body.suggestion);
        const confirmed = await guest.answer(runId, n, '', { suggestionId: body.suggestion.id });
        expect(confirmed.body).toMatchObject({
          status: 'accepted',
          result: { answer: { display: body.suggestion.display }, viaSuggestion: true },
        });
      });

      it('confirms a pending suggestion after the last attempt', async () => {
        const w = world();
        const n = goToSheetWith(w, (p) => typoFor(w, p, 'suggest') !== null);
        const { guest, runId } = await newPlayer(w);
        await playRounds(w, guest, runId, 0, n);
        await openRound(w, guest, runId, n);
        for (let i = 1; i < MAX_ATTEMPTS_PER_ROUND; i++) await guest.answer(runId, n, NONSENSE);
        const { body } = await guest.answer(runId, n, typoFor(w, todaysPrompts(w)[n]!, 'suggest')!);
        if (body.status !== 'suggest') throw new Error(`got ${body.status}`);
        expect(body.attemptsLeft).toBe(0);
        const confirmed = await guest.answer(runId, n, '', { suggestionId: body.suggestion.id });
        expect(confirmed.body.status).toBe('accepted');
      });

      it('ambiguous, with at most four options that each score', async () => {
        const w = world();
        const n = goToSheetWith(w, (p) => p.ambiguous.length > 0);
        const { guest, runId } = await newPlayer(w);
        await playRounds(w, guest, runId, 0, n);
        await openRound(w, guest, runId, n);
        const { body } = await guest.answer(runId, n, todaysPrompts(w)[n]!.ambiguous[0]!.text);
        if (body.status !== 'ambiguous') throw new Error(`got ${body.status}`);
        expect(body.options.length).toBeGreaterThanOrEqual(2);
        expect(body.options.length).toBeLessThanOrEqual(4);
        expect((await guest.answer(runId, n, body.options[0]!)).body.status).toBe('accepted');
      });

      it('locked after 40 attempts, until the clock ends', async () => {
        const w = world();
        const { guest, runId } = await newPlayer(w);
        await openRound(w, guest, runId, 0);
        for (let i = 0; i < MAX_ATTEMPTS_PER_ROUND; i++) {
          expect((await guest.answer(runId, 0, NONSENSE)).body.status).toBe('unknown');
        }
        const right = todaysPrompts(w)[0]!.answers[0]!.display;
        expect((await guest.answer(runId, 0, right)).body).toEqual({
          status: 'locked',
          attemptsLeft: 0,
          serverNow: w.clock.now,
        });
        expect((await timeOut(w, guest, runId, 0)).body.rounds[0]!.status).toBe('done');
      });

      it('final scores an exact match and closes the round otherwise', async () => {
        const w = world();
        const { guest, runId } = await newPlayer(w);
        const right = todaysPrompts(w)[0]!.answers[0]!.display;
        await openRound(w, guest, runId, 0);
        w.clock.now += ROUND_MS + 200;
        expect((await guest.answer(runId, 0, right, { final: true })).body).toMatchObject({
          status: 'accepted',
          result: { elapsedMs: ROUND_MS },
        });
        await openRound(w, guest, runId, 1);
        w.clock.now += ROUND_MS;
        const late = await guest.answer(runId, 1, NONSENSE, { final: true });
        expect(late).toMatchObject({ status: 200, body: { status: 'late', result: { tier: 'none', answer: null } } });
      });

      it('replays an attempt, also after the round is done', async () => {
        const w = world();
        const { guest, runId } = await newPlayer(w);
        await openRound(w, guest, runId, 0);
        const wrong = { attemptId: attemptId() };
        const first = await guest.answer(runId, 0, NONSENSE, wrong);
        expect((await guest.answer(runId, 0, NONSENSE, wrong)).body).toEqual(first.body);
        const right = { attemptId: attemptId() };
        const text = todaysPrompts(w)[0]!.answers[0]!.display;
        const scored = await guest.answer(runId, 0, text, right);
        w.clock.now += ROUND_MS * 2;
        const replay = await guest.answer(runId, 0, text, right);
        expect(replay.body).toMatchObject({ status: 'accepted', result: (scored.body as Accepted).result });
        expect((await guest.answer(runId, 0, text)).body.error.code).toBe('ROUND_NOT_OPEN');
      });
    });

    describe('timer', () => {
      it('accepts up to the end of the grace period and not a millisecond later', async () => {
        const w = world();
        const { guest, runId } = await newPlayer(w);
        const prompts = todaysPrompts(w);
        const opened = await openRound(w, guest, runId, 0);
        w.clock.now = opened.current!.deadlineAt + GRACE_MS;
        expect((await guest.answer(runId, 0, prompts[0]!.answers[0]!.display)).body.status).toBe('accepted');

        const next = await openRound(w, guest, runId, 1);
        w.clock.now = next.current!.deadlineAt + GRACE_MS + 1;
        const late = await guest.answer(runId, 1, prompts[1]!.answers[0]!.display);
        expect(late).toMatchObject({
          status: 200,
          body: {
            status: 'late',
            result: { tier: 'none', profit: 0, reason: 'timeout' },
            run: { phase: 'idle', roundIndex: 2 },
          },
        });
        expect((await w.store.getTallies(prompts[1]!.id)).total).toBe(1);
        // Another late answer to the same round is told the same.
        expect((await guest.answer(runId, 1, NONSENSE)).body.status).toBe('late');
        expect((await w.store.getTallies(prompts[1]!.id)).total).toBe(1);
      });

      it('never moves a deadline, and opens one round at a time in order', async () => {
        const w = world();
        const { guest, runId } = await newPlayer(w);
        const opened = await openRound(w, guest, runId, 0);
        w.clock.now += 10_000;
        expect((await guest.start(runId, 0)).body.current).toEqual(opened.current);
        for (const n of [1, 6]) {
          expect(await guest.start(runId, n)).toMatchObject({
            status: 409,
            body: { error: { code: 'ROUND_NOT_AVAILABLE' }, run: { phase: 'answering', roundIndex: 0 } },
          });
        }
        await timeOut(w, guest, runId, 0);
        expect((await guest.start(runId, 0)).body.error.code).toBe('ROUND_NOT_AVAILABLE');
      });

      it('refuses to end a round before its time, and loses nothing by it', async () => {
        const w = world();
        const { guest, runId } = await newPlayer(w);
        const right = todaysPrompts(w)[0]!.answers[0]!.display;
        const { deadlineAt } = (await openRound(w, guest, runId, 0)).current!;
        for (const now of [w.clock.now + 2_000, deadlineAt - 1]) {
          w.clock.now = now;
          // An exact match too: at zero the box may hold the beginning of a longer answer.
          for (const reply of [
            await guest.close(runId, 0),
            await guest.answer(runId, 0, NONSENSE, { final: true }),
            await guest.answer(runId, 0, right, { final: true }),
          ]) {
            expect(reply).toMatchObject({
              status: 409,
              body: {
                error: { code: 'ROUND_NOT_AVAILABLE' },
                run: { phase: 'answering', current: { index: 0, deadlineAt, attemptsLeft: 40 } },
              },
            });
          }
        }
        w.clock.now = deadlineAt;
        expect((await guest.answer(runId, 0, right, { final: true })).body.status).toBe('accepted');
      });

      it('settles an abandoned round on any read', async () => {
        for (const read of ['session', 'run', 'start'] as const) {
          const w = world();
          const { guest, runId } = await newPlayer(w);
          await openRound(w, guest, runId, 0);
          w.clock.now += ROUND_MS + GRACE_MS + 1;
          if (read === 'session') expect((await guest.session()).daily!.rounds[0]!.result!.reason).toBe('timeout');
          if (read === 'run') expect((await guest.run(runId)).body.rounds[0]!.result!.reason).toBe('timeout');
          if (read === 'start') expect((await guest.start(runId, 1)).body.current!.index).toBe(1);
          expect((await w.store.getTallies(todaysPrompts(w)[0]!.id)).total).toBe(1);
        }
      });

      it('stores the timeout even when the request itself is refused', async () => {
        const w = world();
        const { guest, runId } = await newPlayer(w);
        await openRound(w, guest, runId, 0);
        w.clock.now += ROUND_MS + GRACE_MS + 1;
        expect((await guest.start(runId, 3)).body).toMatchObject({
          error: { code: 'ROUND_NOT_AVAILABLE' },
          run: { phase: 'idle', roundIndex: 1 },
        });
        expect((await w.store.getTallies(todaysPrompts(w)[0]!.id)).total).toBe(1);
      });
    });

    it('restores every phase after a reload', async () => {
      const w = world();
      const { guest, runId } = await newPlayer(w);
      const reload = async (phase: RunSnapshot['phase']) => {
        const again = w.guest();
        again.cookie = guest.cookie;
        const { daily } = await again.session();
        expect(daily).toEqual((await guest.run(runId)).body);
        expect(daily!.phase).toBe(phase);
      };
      await reload('idle');
      const opened = (await guest.start(runId, 0)).body;
      await reload('countdown');
      w.clock.now = opened.current!.startsAt;
      await guest.answer(runId, 0, NONSENSE);
      await reload('answering');
      await timeOut(w, guest, runId, 0);
      await reload('idle');
      await playRounds(w, guest, runId, 1, 7);
      await reload('finished');
    });

    it('starts a new day at midnight in New York and lets the old run finish', async () => {
      const w = world();
      w.clock.now = Date.UTC(2026, 11, 25, 4, 59, 0);
      const { guest, runId } = await newPlayer(w);
      await playRounds(w, guest, runId, 0, 2);
      w.clock.now = Date.UTC(2026, 11, 25, 5, 0, 0);
      expect(await guest.session()).toMatchObject({ day: { dayId: '2026-12-25', sheetNo: 2 }, daily: null });
      const today = await guest.create('daily');
      expect(today).toMatchObject({ status: 201, body: { runId: 'd-2026-12-25', sheetNo: 2 } });
      const old = await playRounds(w, guest, runId, 2, 7);
      expect(old).toMatchObject({ phase: 'finished', dayId: '2026-12-24' });
      expect((await w.store.getHistogram('2026-12-24')).total).toBe(1);
      expect((await w.store.getHistogram('2026-12-25')).total).toBe(0);
      // Yesterday's sheet does not open today's practice.
      expect((await guest.create('practice')).body.error.code).toBe('DAILY_NOT_FINISHED');
    });

    it('draws practice sheets away from today and from the previous practice sheet', async () => {
      const w = world();
      const { guest, runId } = await newPlayer(w);
      await playRounds(w, guest, runId, 0, 7, () => null);
      const seen = todaysPrompts(w);
      const free = (slot: number, used: Set<string>) => bundle.prompts.some((p) => p.slot === slot && !used.has(p.id));
      let used = new Set(seen.map((p) => p.id));
      for (let sheet = 0; sheet < 3; sheet++) {
        const practice = (await guest.create('practice')).body;
        const done = await playRounds(w, guest, practice.runId, 0, 7, () => null);
        const ids = done.rounds.map((r) => r.prompt!.id);
        ids.forEach((id, i) => {
          expect(w.content.prompt(id)!.slot).toBe(i + 1);
          if (free(i + 1, used)) expect(used.has(id)).toBe(false);
        });
        for (const id of ids) expect((await w.store.getTallies(id)).total).toBe(seen.some((p) => p.id === id) ? 1 : 0);
        used = new Set([...seen.map((p) => p.id), ...ids]);
      }
    });

    it('shows tallies from 50 players and a percentile from 100, with the true counts', async () => {
      const w = world();
      const prompt = todaysPrompts(w)[0]!;
      const [mine, other] = [prompt.answers[0]!, prompt.answers[1]!];
      const bot = (answerId: string | null) => ({ type: 'tally', promptId: prompt.id, answerId }) as const;
      await w.store.applyEffects([...Array(30).fill(bot(other.id)), ...Array(18).fill(bot(null))]);
      await w.store.applyEffects(
        Array.from({ length: 98 }, (_, i) => ({ type: 'finish', dayId: '2026-12-24', total: i < 40 ? 0 : 7000 })),
      );
      const finish = async () => {
        w.clock.now = Math.max(w.clock.now, NOON) + 16_000;
        const { guest, runId } = await newPlayer(w);
        const run = await playRounds(w, guest, runId, 0, 7, (_, n) => (n === 0 ? mine.display : null));
        w.clock.now += 16_000;
        return { run, later: (await guest.run(runId)).body, sheet: (await guest.sheet(runId, 0)).body };
      };

      // 49 players on the prompt, 99 finished runs.
      const before = await finish();
      expect(before.later.rounds[0]!.result!.tally).toBeUndefined();
      expect(before.later.percentile).toBeNull();
      expect(before.sheet.total).toBeNull();
      expect(before.sheet.answers.every((a) => a.count === undefined)).toBe(true);

      // 50 and 100.
      const after = await finish();
      expect(after.later.rounds[0]!.result!.tally).toEqual({ count: 2, total: 50 });
      expect(after.later.percentile).toEqual({ below: TIERS[mine.tier].profit > 0 ? 40 : 0, sample: 100 });
      expect(after.sheet.total).toBe(50);
      const counts = Object.fromEntries(after.sheet.answers.map((a) => [a.display, a.count]));
      expect(counts[mine.display]).toBe(2);
      expect(counts[other.display]).toBe(30);
      expect(Object.values(counts).reduce((a, b) => a! + b!)).toBe(32);
    });

    it('reveals nothing about a prompt before it is resolved', async () => {
      // One schedule cycle: every prompt of the bundle.
      for (let day = 0; day < Math.ceil(bundle.prompts.length / 7); day++) {
        const w = world();
        w.clock.now += day * DAY_MS;
        const { guest, runId } = await newPlayer(w);
        const prompts = todaysPrompts(w);
        for (let n = 0; n < 7; n++) {
          const prompt = prompts[n]!;
          const jackpot = prompt.answers.find((a) => a.tier === 'fattail')!.display;
          let allowed: string[] = [];
          let scanned = 0;
          guest.onReply = (reply) => {
            const body = reply.body as AnswerResponse;
            if (body.status === 'suggest') {
              expect(body.suggestion.display).not.toBe(jackpot);
              allowed = [body.suggestion.display];
            } else if (body.status === 'ambiguous') {
              expect(body.options).not.toContain(jackpot);
              allowed = body.options;
            }
            expectNoLeak(w, reply, prompt, allowed);
            allowed = body.status === 'suggest' ? allowed : [];
            scanned++;
          };
          await guest.session();
          expect((await guest.sheet(runId, n)).body.error.code).toBe('RUN_NOT_FINISHED');
          await guest.start(runId, n);
          await guest.start(runId, 6);
          w.clock.now += COUNTDOWN_MS;
          await guest.answer(runId, n, NONSENSE);
          await guest.answer(runId, n, 'x'.repeat(61));
          await guest.sheet(runId, n);
          for (const text of [typoFor(w, prompt, 'close'), prompt.ambiguous[0]?.text]) {
            if (text) await guest.answer(runId, n, text);
          }
          const typo = typoFor(w, prompt, 'suggest');
          if (typo) {
            const { body } = await guest.answer(runId, n, typo);
            expect(body.status).toBe('suggest');
            const { daily } = await guest.session();
            expect(daily!.current!.suggestion!.display).toBe(
              (body as { suggestion: { display: string } }).suggestion.display,
            );
          }
          await guest.answer(runId, n, NONSENSE);
          await guest.run(runId);
          expect(scanned).toBeGreaterThan(8);
          guest.onReply = () => {};
          await timeOut(w, guest, runId, n);
        }
        expect((await guest.sheet(runId, 0)).status).toBe(200);
      }
    }, 60_000);
  });
}
