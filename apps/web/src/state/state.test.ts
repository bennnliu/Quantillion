import { act, renderHook } from '@testing-library/react';
import { type AnswerRequest, nextResetAt } from '@quantillion/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type FakeOptions, FakeServer } from '../api/fake';
import type { TransportRequest } from '../api/transport';
import { CLOSE_MARGIN_MS, GameController } from './controller';
import { LAB_STATES, labOptions } from './lab';
import { closingRequest, type GameState, initialState, modeOf, promptOf, reduce, resultOf, screenOf } from './machine';
import { shareText } from './share';
import { type Game, useGame, useResetCountdown, useRoundClock } from './useGame';
import { averageProfit, formatHms, percentHigherThan, revealIndex, skylineTowers } from './view';

const T0 = Date.parse('2027-01-04T19:00:00Z');
const open: GameController[] = [];

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
});
afterEach(() => {
  for (const game of open.splice(0)) game.disconnect();
  vi.useRealTimers();
});

const flush = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

async function boot(options: FakeOptions = {}) {
  const server = new FakeServer(options);
  const game = new GameController({ transport: server });
  open.push(game);
  game.connect();
  await flush();
  const input = document.createElement('input');
  document.body.append(input);
  game.attachInput(input);
  game.subscribe(() => {
    input.value = game.getState().input;
  });
  return { server, game, input, state: () => game.getState() };
}

/** A daily run in prompt 4, 10 s into the clock. */
const inRound = (options: FakeOptions = {}) =>
  boot({ done: ['edge', 'none', 'consensus'], open: { elapsedMs: 10_000 }, ...options });

/** The same, with options that the test changes later. */
const inRoundWith = (options: FakeOptions) =>
  boot(Object.assign(options, { done: ['edge', 'none', 'consensus'], open: { elapsedMs: 10_000 } }));

async function type(game: GameController, text: string) {
  game.setInput(text);
  game.submit();
  await flush();
}

/** A clock that a change of the system time does not move. */
const steady = () => {
  const start = performance.now();
  return () => T0 + performance.now() - start;
};

const sent = (server: FakeServer, action: string) => server.requests.filter((r) => r.path.endsWith(action));
const answers = (server: FakeServer) => sent(server, '/answer').map((r) => r.body as AnswerRequest);
const isAnswer = (r: TransportRequest) => r.path.endsWith('/answer');

describe('a daily run', () => {
  it('goes from landing through seven prompts to results', async () => {
    const { game, state, input } = await boot();
    expect(state()).toMatchObject({ phase: 'landing', day: { sheetNo: 12 }, run: null });
    game.start();
    expect(document.activeElement).toBe(input);
    expect(state().phase).toBe('starting');
    expect(screenOf(state())).toBe('landing');
    await flush();
    const texts = ['apple', 'gold', 'hurdy gurdy', 'tokyo', 'hamlet', 'phi', 'noose'];
    for (const [i, text] of texts.entries()) {
      expect(state()).toMatchObject({ phase: 'countdown', round: i, input: '' });
      expect(promptOf(state())?.text).toMatch(/^Name /);
      game.setInput(text);
      game.submit(); // Enter does nothing yet
      await flush(2_900);
      expect(state().phase).toBe('countdown');
      await flush(100);
      expect(state()).toMatchObject({ phase: 'answering', input: text, pending: null });
      game.submit();
      await flush();
      expect(state()).toMatchObject({ phase: 'reveal', animating: true, round: i, input: '' });
      expect(revealIndex(state())).toBe(i);
      await flush(500);
      game.revealDone();
      expect(revealIndex(state())).toBeNull();
      game.advance();
      await flush();
    }
    expect(state()).toMatchObject({ phase: 'results', alreadyPlayed: false });
    expect(state().run).toMatchObject({ phase: 'finished', total: 100 + 100 + 1000 + 150 + 100 + 850 + 600 });
    expect(state().daily).toBe(state().run);
  });

  it('keeps text typed while the start request is out', async () => {
    const { game, state } = await boot();
    game.start();
    game.setInput('fig');
    await flush();
    expect(state()).toMatchObject({ phase: 'countdown', input: 'fig' });
  });

  it('stays on the screen with an error when a start fails, and does not create a second practice run', async () => {
    const { game, state, server } = await boot({ done: ['edge', 'edge', 'edge', 'edge', 'edge', 'edge', 'edge'] });
    server.fault = (r) => (r.path.endsWith('/start') ? 'network' : undefined);
    game.practice();
    await flush();
    expect(state()).toMatchObject({ phase: 'results', error: 'start' });
    server.fault = undefined;
    game.practice();
    await flush();
    expect(state()).toMatchObject({ phase: 'countdown', round: 0, error: null });
    expect(modeOf(state())).toBe('practice');
    expect(sent(server, '/runs')).toHaveLength(1);
  });

  it('says when it is rate limited', async () => {
    const { game, state } = await boot({
      fault: (r) => (r.path === '/runs' ? { status: 429, body: undefined } : undefined),
    });
    game.start();
    await flush();
    expect(state()).toMatchObject({ phase: 'landing', error: 'rate' });
  });
});

describe('answering', () => {
  it('gives feedback for every refusal and handles the text selection', async () => {
    const { game, state, input } = await inRound();
    await type(game, 'zzz');
    expect(state()).toMatchObject({ feedback: { kind: 'unknown', text: 'zzz' }, input: 'zzz', nudge: 1 });
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 3]);
    await type(game, 'Ngerulmudd');
    expect(state().feedback).toEqual({ kind: 'close', text: 'Ngerulmudd' });
    expect([input.selectionStart, input.selectionEnd]).toEqual([10, 10]);
    await type(game, 'port');
    expect(state().feedback).toMatchObject({
      kind: 'ambiguous',
      options: ['Port Louis', 'Port Moresby', 'Port of Spain'],
    });
    game.submitOption('Port Louis');
    await flush();
    expect(resultOf(state())).toMatchObject({ tier: 'darkpool', typed: 'Port Louis' });
  });

  it.each(['   ', '\u200b\u200b', ' \u200d\ufeff\u3164'])(
    'nudges on an empty box without a request (%j)',
    async (text) => {
      const { game, state, server } = await inRound();
      await type(game, text);
      expect(state()).toMatchObject({ nudge: 1, feedback: { kind: 'none' } });
      expect(answers(server)).toHaveLength(0);
    },
  );

  it('confirms a suggestion with Enter', async () => {
    const { game, state, server } = await inRound();
    await type(game, 'Pariss');
    expect(state().feedback).toMatchObject({ kind: 'suggest', suggestion: { display: 'Paris' } });
    game.submit();
    await flush();
    expect(resultOf(state())).toMatchObject({ viaSuggestion: true, answer: { display: 'Paris' } });
    expect(answers(server)[1]).toMatchObject({ text: '', suggestionId: expect.any(String) });
  });

  it('cancels a suggestion on any edit and on Esc', async () => {
    const { game, state } = await inRound();
    await type(game, 'Pariss');
    game.setInput('Paris');
    expect(state().feedback.kind).toBe('none');
    await type(game, 'Londonn');
    game.dismiss();
    expect(state()).toMatchObject({ feedback: { kind: 'none' }, input: 'Londonn' });
  });

  it('does not arm a suggestion for text that has been replaced meanwhile', async () => {
    const { game, state } = await inRound({ latencyMs: 100 });
    await flush(100);
    game.setInput('Pariss');
    game.submit();
    game.setInput('Cairo');
    await flush(100);
    expect(state()).toMatchObject({ feedback: { kind: 'close', text: 'Pariss' }, input: 'Cairo' });
  });

  it('sends one request at a time and queues Enter on new text', async () => {
    const { game, state, server } = await inRound({ latencyMs: 600 });
    await flush(600);
    game.setInput('zzz');
    game.submit();
    game.submit();
    await flush(399);
    expect(state().feedback).toMatchObject({ kind: 'checking', slow: false });
    await flush(1);
    expect(state().feedback).toMatchObject({ kind: 'checking', slow: true });
    game.setInput('cairo');
    game.submit();
    expect(answers(server)).toHaveLength(1);
    await flush(200);
    expect(answers(server).map((a) => a.text)).toEqual(['zzz', 'cairo']);
    await flush(600);
    expect(state().phase).toBe('reveal');
  });

  it('locks the box at the attempt limit and closes at zero', async () => {
    const { game, state, server } = await inRound({ open: { elapsedMs: 10_000, attempts: 40 } });
    expect(state().feedback.kind).toBe('locked');
    game.setInput('paris');
    game.submit();
    expect(state().input).toBe('');
    await flush(15_000 + CLOSE_MARGIN_MS);
    expect(answers(server)).toHaveLength(0);
    expect(state()).toMatchObject({ phase: 'reveal' });
  });

  it('caps the input length', async () => {
    const { game, state } = await inRound();
    game.setInput('x'.repeat(80));
    expect(state().input).toHaveLength(60);
  });
});

describe('zero', () => {
  it('sends unsent text once as final, and scores an exact match', async () => {
    const { game, state, server } = await inRound();
    game.setInput('Vaduz');
    await flush(15_000 + CLOSE_MARGIN_MS);
    expect(answers(server)).toEqual([{ text: 'Vaduz', final: true, attemptId: expect.any(String) }]);
    expect(resultOf(state())).toMatchObject({ tier: 'darkpool' });
  });

  it.each([
    ['an empty box', ''],
    ['text that was already refused', 'zzz'],
  ])('closes the round with %s', async (_, text) => {
    const { game, state, server } = await inRound();
    if (text) await type(game, text);
    await flush(15_000 + CLOSE_MARGIN_MS);
    expect(sent(server, '/close')).toHaveLength(1);
    expect(answers(server).filter((a) => a.final)).toHaveLength(0);
    expect(state()).toMatchObject({ phase: 'reveal', animating: true });
    expect(resultOf(state())).toMatchObject({ tier: 'none', reason: 'timeout' });
  });

  it('waits for an answer in flight, then settles once', async () => {
    const { game, state, server } = await inRound({ latencyMs: 300 });
    await flush(300);
    await flush(14_400);
    game.setInput('zzz');
    game.submit();
    await flush(250);
    expect(state()).toMatchObject({ phase: 'closing', feedback: { kind: 'none' } });
    expect(sent(server, '/close')).toHaveLength(0);
    await flush(600);
    expect(sent(server, '/close')).toHaveLength(1);
    expect(state().phase).toBe('reveal');
  });
});

describe('the closing request', () => {
  // A request that is slower than its reply makes the estimated clock run ahead of the server's.
  it.each([40, 200, 700])('is not early after a first request that took %i ms', async (latencyMs) => {
    const options: FakeOptions = { latencyMs };
    const { server, state } = await inRoundWith(options);
    await flush(latencyMs);
    options.latencyMs = 0;
    const refused: number[] = [];
    const { request } = server;
    server.request = async (req) => {
      const res = await request.call(server, req);
      if (res.status >= 400) refused.push(res.status);
      return res;
    };
    await flush(16_000);
    expect(state().phase).toBe('reveal');
    expect(sent(server, '/close')).toHaveLength(1);
    expect(refused).toEqual([]);
  });

  it('sends the box as it stood at zero, a moment later', async () => {
    const { game, server } = await inRound();
    game.setInput('Vaduz');
    await flush(15_000);
    expect(answers(server)).toHaveLength(0);
    game.setInput('Lima');
    await flush(CLOSE_MARGIN_MS);
    expect(answers(server)).toMatchObject([{ text: 'Vaduz', final: true }]);
  });
});

describe('the device clock', () => {
  const step = (ms: number) => vi.setSystemTime(Date.now() + ms);

  it.each([600_000, -600_000, -30_000])('may be moved by %i ms in the middle of a round', async (ms) => {
    // The server keeps its own time.
    const { game, state, server } = await inRound({ now: steady() });
    game.setInput('half typ');
    step(ms);
    document.dispatchEvent(new Event('visibilitychange'));
    await flush(14_000);
    expect(state()).toMatchObject({ phase: 'answering', input: 'half typ' });
    expect(state().run!.current!.deadlineAt - game.serverNow()).toBeCloseTo(1_000, 0);
    expect(answers(server)).toHaveLength(0);
    await flush(1_000 + CLOSE_MARGIN_MS);
    expect(state().phase).toBe('reveal');
  });

  it('asks for the time after a sleep and catches up', async () => {
    const { state, server } = await inRound();
    // The page's own clock stands still while the device sleeps; Date and the server go on.
    step(12_000);
    await flush(250);
    expect(sent(server, '/health')).toHaveLength(1);
    await flush(2_700);
    expect(state().phase).toBe('answering');
    await flush(100 + CLOSE_MARGIN_MS);
    expect(state().phase).toBe('reveal');
  });
});

describe('the server has the last word on zero', () => {
  /** The first reply is slow one way, so the estimate runs ahead of the server. */
  async function ahead(ms: number) {
    const game = await inRound();
    game.server.skew = -ms;
    return game;
  }

  it('goes on with the round when a close comes far too early', async () => {
    const { state, server, input } = await ahead(8_000);
    await flush(15_000 + CLOSE_MARGIN_MS);
    expect(sent(server, '/close')).toHaveLength(1);
    expect(state()).toMatchObject({ phase: 'answering', round: 3 });
    expect(document.activeElement).toBe(input);
    await flush(7_900 - CLOSE_MARGIN_MS);
    expect(state().phase).toBe('answering');
    await flush(100 + CLOSE_MARGIN_MS);
    expect(sent(server, '/close')).toHaveLength(2);
    expect(state().phase).toBe('reveal');
  });

  it('does not lock in half a word, and keeps it in the box', async () => {
    const { game, state, server } = await ahead(8_000);
    game.setInput('Lima');
    await flush(15_000 + CLOSE_MARGIN_MS);
    expect(answers(server)).toHaveLength(1);
    expect(state()).toMatchObject({ phase: 'answering', input: 'Lima', pending: null });
    await flush(8_000);
    expect(resultOf(state())?.answer?.display).toBe('Lima');
  });

  it('waits quietly when it is only a moment early', async () => {
    const { game, state, server } = await ahead(300);
    game.setInput('Lima');
    const phases = new Set<string>();
    await flush(14_999);
    game.subscribe(() => phases.add(state().phase));
    await flush(1);
    expect(state().phase).toBe('closing');
    await flush(400);
    expect(answers(server)).toHaveLength(2);
    expect(resultOf(state())?.answer?.display).toBe('Lima');
    expect([...phases]).toEqual(['closing', 'reveal']);
  });
});

describe('reveal', () => {
  it('ignores Enter for 400 ms and key repeats, then skips, then advances', async () => {
    const { game, state } = await inRound();
    await type(game, 'paris');
    game.advance();
    expect(state()).toMatchObject({ phase: 'reveal', animating: true });
    await flush(400);
    game.advance(true);
    expect(state().animating).toBe(true);
    game.advance();
    expect(state()).toMatchObject({ phase: 'reveal', animating: false, skipToken: 1 });
    game.advance();
    await flush();
    expect(state()).toMatchObject({ phase: 'countdown', round: 4 });
  });
});

describe('returning', () => {
  it('resumes a round with the time that is left', async () => {
    const { state } = await inRound();
    expect(state()).toMatchObject({ phase: 'answering', round: 3, run: { current: { deadlineAt: T0 + 15_000 } } });
  });

  it('shows the settled reveal between rounds', async () => {
    const { state } = await boot({ done: ['edge', 'none'] });
    expect(state()).toMatchObject({ phase: 'reveal', animating: false, round: 1 });
  });

  it('shows results when today is finished', async () => {
    const { game, state } = await boot({ done: ['edge', 'edge', 'edge', 'edge', 'edge', 'edge', 'edge'] });
    expect(state()).toMatchObject({ phase: 'results', alreadyPlayed: true });
    const sheet = await game.loadSheet(1);
    expect(sheet.answers).toHaveLength(118);
    expect(sheet.answers[0]!.tier).toBe('fattail');
    expect(game.loadSheet(1)).toBe(game.loadSheet(1));
  });

  it('prefers an unfinished practice run and leads back to today', async () => {
    const { game, state } = await boot({ mode: 'practice', done: ['edge', 'edge', 'edge', 'edge', 'edge', 'edge'] });
    expect(state()).toMatchObject({ phase: 'reveal', round: 5 });
    expect(modeOf(state())).toBe('practice');
    await flush(400);
    game.advance();
    await flush(28_000 + CLOSE_MARGIN_MS);
    await flush(400);
    game.advance();
    game.advance();
    expect(state()).toMatchObject({ phase: 'results', alreadyPlayed: false });
    game.showDaily();
    expect(modeOf(state())).toBe('daily');
  });

  it('opens a practice run that was created but not started', async () => {
    const { state } = await boot({ mode: 'practice' });
    expect(state()).toMatchObject({ phase: 'countdown', round: 0 });
    expect(modeOf(state())).toBe('practice');
  });

  it('refreshes the landing page at midnight', async () => {
    const { state } = await boot();
    await flush(nextResetAt(T0) - T0 + 100);
    expect(state()).toMatchObject({ phase: 'landing', newDay: false, day: { sheetNo: 13 } });
  });

  it('flags the new day on results', async () => {
    const { state } = await boot({ done: ['edge', 'edge', 'edge', 'edge', 'edge', 'edge', 'edge'] });
    await flush(nextResetAt(T0) - T0 + 100);
    expect(state()).toMatchObject({ phase: 'results', newDay: true });
  });
});

describe('network trouble', () => {
  it('offers a retry when the first load fails', async () => {
    const { game, state, server } = await boot({ fault: () => 'network' });
    expect(state().phase).toBe('fatal');
    server.fault = undefined;
    game.retry();
    await flush();
    expect(state().phase).toBe('landing');
  });

  it('repeats a lost answer with the same id and scores it once', async () => {
    let lost = 0;
    const { game, state, server } = await inRound({ fault: (r) => (isAnswer(r) && lost++ < 2 ? 'lost' : undefined) });
    await type(game, 'cairo');
    expect(state()).toMatchObject({ net: 'retrying', phase: 'answering' });
    await flush(1_500);
    expect(new Set(answers(server).map((a) => a.attemptId)).size).toBe(1);
    expect(answers(server)).toHaveLength(3);
    expect(state()).toMatchObject({ phase: 'reveal', net: 'ok', run: { total: 600 + 0 + 100 + 300 } });
  });

  it('shows the banner after zero and redraws from the server on retry', async () => {
    const { game, state, server } = await inRound({ fault: (r) => (r.path === '/session' ? undefined : 'network') });
    await type(game, 'cairo');
    await flush(17_500);
    expect(state()).toMatchObject({ phase: 'closing', net: 'down' });
    game.retry();
    await flush();
    expect(state().net).toBe('down');
    server.fault = undefined;
    window.dispatchEvent(new Event('online'));
    await flush();
    expect(state()).toMatchObject({ phase: 'reveal', animating: true, net: 'ok' });
    expect(resultOf(state())?.tier).toBe('none');
  });

  it('keeps the banner while RETRY is on its way, and lets Enter press it', async () => {
    const { game, state, server } = await inRound({ fault: (r) => (r.path === '/session' ? undefined : 'network') });
    await type(game, 'cairo');
    await flush(17_500);
    server.fault = () => 'hang';
    const before = server.requests.length;
    game.submit();
    game.submit();
    expect(state()).toMatchObject({ net: 'down', reconnecting: true });
    expect(server.requests).toHaveLength(before + 1);
    await flush(8_000);
    expect(state()).toMatchObject({ net: 'down', reconnecting: false });
  });

  it('gives the focus back when a start fails', async () => {
    const { game, state, input } = await boot({ fault: (r) => (r.path === '/runs' ? 'network' : undefined) });
    const button = document.body.appendChild(document.createElement('button'));
    button.focus();
    game.start();
    expect(document.activeElement).toBe(input);
    await flush();
    expect(state()).toMatchObject({ phase: 'landing', error: 'start' });
    expect(document.activeElement).toBe(button);
  });

  it('settles again when the retry finds the round still open', async () => {
    const { game, state, server } = await inRound({ fault: (r) => (isAnswer(r) ? 'network' : undefined) });
    await type(game, 'cairo');
    await flush(15_000);
    server.fault = undefined;
    await flush(1_000);
    expect(resultOf(state())?.tier).toBe('offindex');
  });

  it('follows the server when another tab has moved on', async () => {
    const { game, state, server } = await inRound();
    const runId = state().run!.runId;
    const { signal } = new AbortController();
    const other = (action: string, body: unknown) =>
      server.request({ method: 'POST', path: `/runs/${runId}/rounds/${action}`, body, signal });
    await other('3/answer', { text: 'lima', attemptId: 'other-tab-1' });
    await type(game, 'paris');
    expect(state()).toMatchObject({ phase: 'reveal', round: 3 });
    expect(resultOf(state())?.answer?.display).toBe('Lima');
    await other('4/start', {});
    server.skew += 30_000;
    await other('4/close', {});
    await flush(500);
    game.advance();
    game.advance();
    await flush();
    expect(state()).toMatchObject({ phase: 'reveal', round: 4, animating: false, error: null });
  });

  it('keeps the round going when an answer is rate limited', async () => {
    const { game, state } = await inRound({
      fault: (r) => (isAnswer(r) ? { status: 429, body: undefined } : undefined),
    });
    await type(game, 'cairo');
    expect(state()).toMatchObject({ phase: 'answering', error: 'rate', pending: null, input: 'cairo', rejected: [] });
  });

  it('tracks the browser going offline', async () => {
    const { state } = await inRound();
    window.dispatchEvent(new Event('offline'));
    expect(state().offline).toBe(true);
    window.dispatchEvent(new Event('online'));
    expect(state().offline).toBe(false);
  });
});

describe('a sheet that is gone', () => {
  const FINISHED = { done: ['edge', 'edge', 'edge', 'edge', 'edge', 'edge', 'edge'] } satisfies FakeOptions;

  it.each(['submit', 'next', 'retry'] as const)('says so after %s', async (action) => {
    const { game, state, server, input } = await inRound();
    if (action === 'next') {
      await type(game, 'paris');
      await flush(400);
      game.revealDone();
    }
    if (action === 'retry') {
      server.fault = () => 'network';
      await flush(20_000);
      expect(state().net).toBe('down');
      server.fault = undefined;
    }
    server.forget();
    if (action === 'submit') await type(game, 'paris');
    if (action === 'next') game.advance();
    if (action === 'retry') game.retry();
    await flush();
    expect(state()).toMatchObject({ phase: 'landing', notice: 'lost' });
    expect(document.activeElement).not.toBe(input);
    game.start();
    await flush();
    expect(state()).toMatchObject({ phase: 'countdown', notice: null });
  });

  it('says so when the answers of a finished sheet cannot be found', async () => {
    const { game, state, server } = await boot(FINISHED);
    server.forget();
    await expect(game.loadSheet(0)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await flush();
    expect(state()).toMatchObject({ phase: 'landing', notice: 'lost' });
  });

  it('says that midnight has passed when practice is asked for on the old results', async () => {
    const { game, state } = await boot(FINISHED);
    await flush(nextResetAt(T0) - T0 + 100);
    game.practice();
    await flush();
    expect(state()).toMatchObject({ phase: 'landing', notice: 'newDay', day: { sheetNo: 13 } });
  });

  it('says nothing on an ordinary visit or when the new sheet was asked for', async () => {
    const { game, state } = await boot(FINISHED);
    expect(state().notice).toBeNull();
    await flush(nextResetAt(T0) - T0 + 100);
    game.reload();
    await flush();
    expect(state()).toMatchObject({ phase: 'landing', notice: null });
  });
});

describe('reducer', () => {
  it('returns the same object for events that do not apply', () => {
    for (const type of ['START', 'CLOCK_OPEN', 'CLOCK_ZERO', 'SKIP', 'ANIM_END', 'DISMISS', 'SHOW_RESULTS'] as const) {
      expect(reduce(initialState, { type })).toBe(initialState);
    }
  });

  it('never sends refused text at zero', () => {
    const state: GameState = { ...initialState, input: ' abc ' };
    expect(closingRequest(state)).toEqual({ kind: 'final', text: 'abc' });
    expect(closingRequest({ ...state, rejected: ['abc'] })).toEqual({ kind: 'close' });
  });
});

describe('view and share', () => {
  it('describes the skyline', async () => {
    const { state } = await inRound();
    const towers = skylineTowers(state());
    expect(towers.map((t) => t.state)).toEqual(['built', 'built', 'built', 'active', 'empty', 'empty', 'empty']);
    expect(towers[1]).toMatchObject({ tier: 'none', caption: 'No Fill' });
    expect(averageProfit(state().run)).toBeCloseTo(700 / 3);
    expect(averageProfit(null)).toBeNull();
  });

  it('formats numbers', () => {
    expect(formatHms(3_723_000)).toBe('01:02:03');
    expect(formatHms(-5)).toBe('00:00:00');
    expect(percentHigherThan({ below: 1034, sample: 1240 })).toBe(83);
  });

  it('writes the share text', async () => {
    const { state } = await boot({ done: ['offindex', 'consensus', 'edge', 'none', 'darkpool', 'crowded', 'fattail'] });
    const run = state().run!;
    expect(shareText(run, 'https://example.test')).toBe(
      'QUANTILLION No. 12\n$3,000 profit · Contrarian\n▃▁▅·▇▂█\nhttps://example.test',
    );
    expect(shareText({ ...run, mode: 'practice', sheetNo: null }, null)).toBe(
      'QUANTILLION practice sheet\n$3,000 profit · Contrarian\n▃▁▅·▇▂█',
    );
  });
});

describe('hooks', () => {
  it('serves the game, the round clock and the reset countdown', async () => {
    const transport = new FakeServer({ open: { elapsedMs: -2_500 } });
    const { result, unmount } = renderHook(
      () => {
        const game: Game = useGame({ transport });
        return { ...game, clock: useRoundClock(game), reset: useResetCountdown(game) };
      },
      { reactStrictMode: true },
    );
    await act(() => flush());
    expect(result.current.game.phase).toBe('countdown');
    expect(result.current.clock).toEqual({ startsIn: 3, remainingMs: 25_000, seconds: 25, fraction: 1 });
    expect(result.current.reset).toBe('10:00:00');
    await act(() => flush(7_500));
    expect(result.current.clock).toMatchObject({ startsIn: 0, seconds: 20, fraction: 0.8 });
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('lab', () => {
  const expected = (name: string): Partial<Record<keyof GameState, unknown>> => {
    if (name === 'landing-starting') return { phase: 'starting', startingFrom: 'landing' };
    if (name === 'landing-start-failed') return { phase: 'landing', error: 'start' };
    if (name === 'landing-rate-limited') return { phase: 'landing', error: 'rate' };
    if (name === 'round-rate-limited') return { phase: 'answering', error: 'rate' };
    if (name === 'round-retrying') return { phase: 'answering', net: 'retrying' };
    if (name === 'round-offline') return { phase: 'answering', offline: true };
    if (name === 'round-typing') return { phase: 'answering', input: 'Lima' };
    if (name === 'round' || name === 'round-low') return { phase: 'answering', input: '' };
    if (name === 'round-checking') return { phase: 'answering', feedback: { kind: 'checking', slow: true } };
    if (name.startsWith('round-')) return { phase: 'answering', feedback: { kind: name.slice(6) } };
    if (name === 'closing') return { phase: 'closing', net: 'ok' };
    if (name === 'closing-down') return { phase: 'closing', net: 'down' };
    if (name === 'reveal-starting') return { phase: 'starting', startingFrom: 'reveal' };
    if (name === 'reveal-start-failed') return { phase: 'reveal', error: 'start', animating: false };
    if (name.startsWith('reveal-')) return { phase: 'reveal', animating: true };
    if (name === 'results') return { phase: 'results', alreadyPlayed: false };
    if (name === 'results-new-day') return { phase: 'results', newDay: true };
    if (name.startsWith('results-')) return { phase: 'results', alreadyPlayed: true };
    return { phase: name };
  };

  async function lab(search: string) {
    const game = new GameController(labOptions(search));
    open.push(game);
    // As React StrictMode does.
    game.connect();
    game.disconnect();
    game.connect();
    await flush(10_000);
    return game;
  }

  it.each(LAB_STATES)('reaches and holds %s', async (name) => {
    const game = await lab(`?state=${name}`);
    expect(game.getState()).toMatchObject(expected(name));
    const tier = /^reveal-(none|consensus|crowded|offindex|edge|darkpool|fattail)$/.exec(name)?.[1];
    if (tier) expect(resultOf(game.getState())?.tier).toBe(tier);
    if (name === 'reveal-alias') {
      const result = resultOf(game.getState())!;
      expect(result.typed).not.toBe(result.answer!.display);
    }
  });

  it.each([1, 2, 3, 5, 6, 7])('reaches every round state on prompt %i, in practice too', async (n) => {
    for (const name of LAB_STATES.filter((s) => /^(round-(unknown|close|suggest|ambiguous)|reveal-\w+)$/.test(s))) {
      const game = await lab(`?state=${name}&round=${n}&practice=1`);
      expect(game.getState(), `${name} on ${n}`).toMatchObject(expected(name));
      expect(modeOf(game.getState())).toBe('practice');
    }
  });

  it('plays on from a frozen state', async () => {
    const game = await lab('?state=reveal-edge&settled=1&data=1');
    expect(game.getState()).toMatchObject({ animating: false });
    expect(resultOf(game.getState())?.tally).toEqual({ count: 12, total: 240 });
    game.advance();
    await flush(3_500);
    expect(game.getState()).toMatchObject({ phase: 'answering', round: 4 });
  });

  it('ignores URLs without a state and names the choices for a wrong one', () => {
    expect(labOptions('')).toBeUndefined();
    expect(() => labOptions('?state=nope')).toThrow(/round-suggest/);
  });
});
