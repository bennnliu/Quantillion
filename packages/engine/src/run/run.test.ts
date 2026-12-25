import type { AnswerRequest, PromptData, RunConfig, RunMode, RunRecord } from '@quantillion/shared';
import { hash8, TIERS } from '@quantillion/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MatchOutcome, PromptIndex } from '../match';
import { closeRound, createRun, percentileOf, RunError, settle, startRound, submitAnswer, toSnapshot } from './index';

/* A scripted matcher: the run machine is tested by the contract of matchAnswer, not by its implementation. */
const matchAnswer = vi.hoisted(() =>
  vi.fn((index: PromptIndex, text: string, opts: { allowFuzzy: boolean }): MatchOutcome => {
    const key = text.trim().toLowerCase();
    const answerId = index.exact.get(key);
    if (answerId) return { kind: 'exact', answerId };
    const many = index.ambiguous.get(key);
    if (many) return { kind: 'ambiguous', answerIds: many };
    if (opts.allowFuzzy && key.startsWith('typo ')) return { kind: 'suggest', answerId: key.slice(5) };
    if (opts.allowFuzzy && key === 'nearly') return { kind: 'close' };
    return { kind: 'unknown' };
  }),
);
vi.mock('../match', async () => ({
  isBlank: (await import('../match/normalize')).isBlank,
  matchAnswer,
  normalize: (t: string) =>
    t
      .trim()
      .toLowerCase()
      .replace(/[^a-z ]/g, ''),
}));

const cfg: RunConfig = { roundMs: 25_000, countdownMs: 3_000, graceMs: 1_500, maxAttempts: 40, maxSuggestions: 3 };
const T0 = 1_800_000_000_000;
const IDS = ['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6'];
const STARTS = T0 + cfg.countdownMs;
const DEADLINE = STARTS + cfg.roundMs;
const LIMIT = DEADLINE + cfg.graceMs;

const ANSWERS: PromptData['answers'] = [
  { id: 'dollar', display: 'US dollar', aliases: ['buck'], tier: 'consensus' },
  { id: 'zloty', display: 'Polish złoty', aliases: [], tier: 'edge' },
  { id: 'krona', display: 'Swedish krona', aliases: [], tier: 'offindex' },
  { id: 'krone', display: 'Danish krone', aliases: [], tier: 'offindex' },
  { id: 'koruna', display: 'Czech koruna', aliases: [], tier: 'darkpool' },
  { id: 'ouguiya', display: 'Mauritanian ouguiya', aliases: [], tier: 'fattail', fact: 'It divides into fifths.' },
];
const promptOf = (id: string): PromptData => ({
  id,
  text: 'Name a currency.',
  label: 'Currency',
  category: 'WORLD MARKETS',
  scope: 'Any currency in circulation.',
  asOf: '2026-11-30',
  difficulty: 1,
  slot: 1,
  strip: { prefix: [], suffix: [] },
  answers: ANSWERS,
  ambiguous: [],
});
const indexOf = (promptId: string): PromptIndex => ({
  promptId,
  answers: new Map(ANSWERS.map(({ id, display, tier, fact }) => [id, { id, display, tier, fact }])),
  exact: new Map(ANSWERS.flatMap((a) => [a.id, a.display.toLowerCase(), ...a.aliases].map((k) => [k, a.id] as const))),
  shortened: new Map(),
  needsContext: new Map(),
  contested: new Set(),
  ambiguous: new Map([['crown', ['ouguiya', 'koruna', 'krona', 'krone', 'dollar']]]),
  fuzzy: [],
  strip: { prefix: [], suffix: [] },
  names: [],
  years: new Map(),
  dated: false,
  people: false,
});

let ids = 0;
let attempts = 0;
beforeEach(() => {
  ids = 0;
  attempts = 0;
  matchAnswer.mockClear();
});

/** Freezes every input, so any mutation throws. */
function freeze<T>(v: T): T {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    Object.values(v).forEach(freeze);
  }
  return v;
}
const fresh = (mode: RunMode = 'daily') =>
  freeze(
    createRun({
      runId: 'd-2027-01-15',
      guestId: 'guest-secret',
      mode,
      dayId: '2027-01-15',
      sheetNo: mode === 'daily' ? 23 : null,
      promptIds: IDS,
      now: T0 - 10,
    }),
  );
const start = (run: RunRecord, n = 0, now = T0) => freeze(startRound(run, n, promptOf(IDS[n]!), now, cfg));
const opened = (mode: RunMode = 'daily') => start(fresh(mode)).run;
const send = (run: RunRecord, req: Partial<AnswerRequest>, now = STARTS + 1_000, n = 0, c = cfg) =>
  freeze(
    submitAnswer(run, n, { text: '', attemptId: `attempt-${++attempts}`, ...req }, now, {
      cfg: c,
      index: indexOf(IDS[n]!),
      newId: () => `sugg-${++ids}`,
    }),
  );
/** Plays rounds 0..count-1 with the same text; each round takes one minute. */
function play(count: number, text = 'zloty', mode: RunMode = 'daily') {
  let run = fresh(mode);
  const effects = [];
  for (let n = 0; n < count; n++) {
    const at = T0 + n * 60_000;
    const t = send(start(run, n, at).run, { text }, at + 4_000, n);
    effects.push(...t.effects);
    run = t.run;
  }
  return { run, effects };
}
function errorOf(fn: () => unknown) {
  try {
    fn();
  } catch (e) {
    return e instanceof RunError ? e.code : e;
  }
  return 'did not throw';
}

describe('createRun', () => {
  it('makes 7 pending rounds', () => {
    const run = fresh();
    expect(run).toMatchObject({ total: 0, version: 1, createdAt: T0 - 10, updatedAt: T0 - 10, finishedAt: null });
    expect(run.rounds.map((r) => [r.promptId, r.status, r.prompt])).toEqual(IDS.map((id) => [id, 'pending', null]));
  });
  it('refuses a sheet that is not 7 prompts', () => {
    expect(() => createRun({ ...fresh(), promptIds: IDS.slice(1), now: T0 })).toThrow(/7 prompt ids/);
  });
});

describe('startRound', () => {
  it('sets the clock once and stores only public prompt fields', () => {
    const t = start(fresh());
    expect(t).toMatchObject({ changed: true, effects: [] });
    expect(t.run).toMatchObject({ updatedAt: T0, version: 1 });
    expect(t.run.rounds[0]).toMatchObject({ status: 'open', startedAt: T0, startsAt: STARTS, deadlineAt: DEADLINE });
    expect(Object.keys(t.run.rounds[0]!.prompt!).sort()).toEqual([
      'asOf',
      'category',
      'difficulty',
      'id',
      'label',
      'scope',
      'text',
    ]);
  });
  it('is idempotent while the round is open', () => {
    const run = opened();
    const again = start(run, 0, T0 + 9_000);
    expect(again.run).toBe(run);
    expect(again).toMatchObject({ changed: false, effects: [] });
  });
  it('refuses a skipped round, a next round while one is open, a done round and a bad index', () => {
    expect(errorOf(() => start(fresh(), 1))).toBe('ROUND_NOT_AVAILABLE');
    expect(errorOf(() => start(opened(), 1))).toBe('ROUND_NOT_AVAILABLE');
    expect(errorOf(() => start(play(1).run, 0))).toBe('ROUND_NOT_AVAILABLE');
    for (const n of [-1, 7, 0.5]) {
      expect(errorOf(() => startRound(fresh(), n, promptOf('p0'), T0, cfg))).toBe('BAD_REQUEST');
    }
  });
  it('refuses the wrong prompt', () => {
    expect(() => startRound(fresh(), 0, promptOf('p3'), T0, cfg)).toThrow(/uses prompt p0/);
  });
});

describe('settle', () => {
  it.each([STARTS - 1, DEADLINE, DEADLINE + 1, LIMIT])('leaves an open round alone at %i', (now) => {
    const run = opened();
    const t = settle(run, now, cfg);
    expect(t.run).toBe(run);
    expect(t).toMatchObject({ changed: false, effects: [] });
  });
  it('times the round out 1 ms after the grace, dated at the deadline', () => {
    const run = send(opened(), { text: 'typo zloty' }).run;
    const t = settle(run, LIMIT + 1, cfg);
    expect(t.changed).toBe(true);
    expect(t.effects).toEqual([{ type: 'tally', promptId: 'p0', answerId: null }]);
    expect(t.run).toMatchObject({ total: 0, updatedAt: LIMIT + 1, finishedAt: null });
    expect(t.run.rounds[0]).toMatchObject({ status: 'done', suggestion: null });
    expect(t.run.rounds[0]!.result).toEqual({
      tier: 'none',
      profit: 0,
      reason: 'timeout',
      answerId: null,
      display: null,
      fact: null,
      typed: null,
      viaSuggestion: false,
      elapsedMs: null,
      attempts: 1,
      seed: hash8('p0:none'),
      resolvedAt: DEADLINE,
    });
    expect(settle(t.run, LIMIT + 2, cfg)).toEqual({ run: t.run, effects: [], changed: false });
  });
  it('finishes the run when the last round times out', () => {
    const at = T0 + 6 * 60_000;
    const run = start(play(6).run, 6, at).run;
    const deadline = run.rounds[6]!.deadlineAt!;
    const t = settle(run, deadline + 86_400_000, cfg);
    expect(t.run.finishedAt).toBe(deadline);
    expect(t.effects).toEqual([
      { type: 'tally', promptId: 'p6', answerId: null },
      { type: 'finish', dayId: '2027-01-15', total: 3600 },
    ]);
    expect(settle(t.run, deadline + 86_400_001, cfg).changed).toBe(false);
  });
  it('repairs a complete run that has no finish time, once', () => {
    const { run } = play(7);
    const t = settle(freeze({ ...run, finishedAt: null }), T0 * 2, cfg);
    expect(t.run).toEqual({ ...run, updatedAt: T0 * 2 });
    expect(t.effects).toEqual([{ type: 'finish', dayId: '2027-01-15', total: 4200 }]);
    expect(settle(t.run, T0 * 2, cfg).changed).toBe(false);
  });
  it('emits nothing for practice', () => {
    expect(settle(opened('practice'), LIMIT + 1, cfg)).toMatchObject({ changed: true, effects: [] });
  });
});

describe('submitAnswer: accepting', () => {
  it('scores an exact match', () => {
    const t = send(opened(), { text: '  Buck ' }, STARTS + 1_234);
    expect(t.outcome).toEqual({ status: 'accepted' });
    expect(t.effects).toEqual([{ type: 'tally', promptId: 'p0', answerId: 'dollar' }]);
    expect(t.run).toMatchObject({ total: 100, updatedAt: STARTS + 1_234, finishedAt: null, version: 1 });
    expect(t.run.rounds[0]!.result).toEqual({
      tier: 'consensus',
      profit: 100,
      reason: 'accepted',
      answerId: 'dollar',
      display: 'US dollar',
      fact: null,
      typed: 'Buck',
      viaSuggestion: false,
      elapsedMs: 1_234,
      attempts: 1,
      seed: hash8('p0:dollar'),
      resolvedAt: STARTS + 1_234,
    });
  });
  it.each([
    ['during the countdown', T0 + 1, 0],
    ['at the start', STARTS, 0],
    ['at the deadline', DEADLINE, 25_000],
    ['1 ms after the deadline', DEADLINE + 1, 25_000],
    ['at the end of the grace', LIMIT, 25_000],
  ])('counts an answer %s', (_, now, elapsedMs) => {
    const t = send(opened(), { text: 'zloty' }, now);
    expect(t.outcome.status).toBe('accepted');
    expect(t.run.rounds[0]!.result).toMatchObject({ profit: 600, elapsedMs, resolvedAt: now });
  });
  it('never scores 1 ms after the grace, settled or not', () => {
    const run = opened();
    expect(errorOf(() => send(run, { text: 'zloty' }, LIMIT + 1))).toBe('ROUND_NOT_OPEN');
    expect(errorOf(() => send(settle(run, LIMIT + 1, cfg).run, { text: 'zloty' }, LIMIT + 1))).toBe('ROUND_NOT_OPEN');
  });
  it('keeps the fact of the jackpot only', () => {
    expect(send(opened(), { text: 'ouguiya' }).run.rounds[0]!.result).toMatchObject({
      profit: 1000,
      fact: 'It divides into fifths.',
    });
  });
  it('finishes on round 7, with one tally per round and one finish', () => {
    const { run, effects } = play(7);
    expect(run).toMatchObject({ total: 7 * TIERS.edge.profit, finishedAt: T0 + 6 * 60_000 + 4_000 });
    expect(effects).toEqual([
      ...IDS.map((promptId) => ({ type: 'tally', promptId, answerId: 'zloty' })),
      { type: 'finish', dayId: '2027-01-15', total: 4200 },
    ]);
  });
  it('gives practice runs no tally and no finish', () => {
    const { run, effects } = play(7, 'zloty', 'practice');
    expect(run.finishedAt).not.toBeNull();
    expect(effects).toEqual([]);
  });
  it('refuses pending and done rounds, bad indexes and a foreign index', () => {
    expect(errorOf(() => send(fresh(), { text: 'zloty' }))).toBe('ROUND_NOT_OPEN');
    expect(errorOf(() => send(play(1).run, { text: 'dollar' }))).toBe('ROUND_NOT_OPEN');
    const deps = { cfg, index: indexOf('p3'), newId: () => 'x' };
    const req = { text: 'zloty', attemptId: 'attempt-x' };
    expect(errorOf(() => submitAnswer(opened(), 7, req, STARTS, deps))).toBe('BAD_REQUEST');
    expect(() => submitAnswer(opened(), 0, req, STARTS, deps)).toThrow(/uses prompt p0/);
  });
});

describe('submitAnswer: other outcomes', () => {
  it('unknown: counts, stays open and logs the normalised text', () => {
    const t = send(opened(), { text: ` Moon Money! ${'x'.repeat(80)}` });
    expect(t.outcome).toEqual({ status: 'unknown' });
    expect(t.run.rounds[0]).toMatchObject({ status: 'open', attempts: 1, result: null });
    expect(t.effects).toEqual([{ type: 'reject', promptId: 'p0', norm: `moon money ${'x'.repeat(49)}` }]);
  });
  it('unknown: does not log text that normalises to nothing', () => {
    expect(send(opened(), { text: '🚀' })).toMatchObject({ outcome: { status: 'unknown' }, effects: [] });
  });
  it('invisible characters only: no attempt, no log, unless it is the final request', () => {
    const t = send(opened(), { text: '\u200b\u200b' });
    expect(t).toMatchObject({ outcome: { status: 'unknown' }, effects: [], changed: false });
    expect(t.run.rounds[0]!.attempts).toBe(0);
    expect(send(opened(), { text: '\u200b', final: true }).outcome).toEqual({ status: 'late' });
  });
  it('close: reveals nothing', () => {
    const t = send(opened(), { text: 'nearly' });
    expect(t).toMatchObject({ outcome: { status: 'close' }, effects: [] });
    expect(t.run.rounds[0]).toMatchObject({ status: 'open', attempts: 1 });
  });
  it('ambiguous: at most 4 displays, by tier then A-Z', () => {
    expect(send(opened(), { text: 'crown' })).toMatchObject({
      effects: [],
      outcome: { status: 'ambiguous', options: ['US dollar', 'Danish krone', 'Swedish krona', 'Czech koruna'] },
    });
  });
});

describe('suggestions', () => {
  const suggested = () => send(opened(), { text: 'typo zloty' }).run;

  it('offers, then confirms by id and ignores the text', () => {
    const run = suggested();
    expect(run.rounds[0]).toMatchObject({
      suggestionsUsed: 1,
      suggestion: { id: 'sugg-1', answerId: 'zloty', display: 'Polish złoty' },
      last: { outcome: { status: 'suggest', suggestion: { id: 'sugg-1', display: 'Polish złoty' } } },
    });
    expect(JSON.stringify(run.rounds[0]!.last)).not.toContain('answerId');
    const t = send(run, { text: 'dollar', suggestionId: 'sugg-1' });
    expect(t.outcome.status).toBe('accepted');
    expect(t.run.rounds[0]).toMatchObject({
      suggestion: null,
      result: { answerId: 'zloty', viaSuggestion: true, typed: 'Polish złoty', attempts: 2 },
    });
  });
  it('confirms together with final', () => {
    expect(send(suggested(), { suggestionId: 'sugg-1', final: true }, LIMIT).outcome.status).toBe('accepted');
  });
  it('rejects a wrong id, counts it and clears the offer', () => {
    const t = send(suggested(), { text: 'zloty', suggestionId: 'sugg-other' });
    expect(t).toMatchObject({ outcome: { status: 'unknown' }, effects: [] });
    expect(t.run.rounds[0]).toMatchObject({ attempts: 2, suggestion: null });
    expect(send(t.run, { suggestionId: 'sugg-1' }).outcome.status).toBe('unknown');
  });
  it.each(['moon', 'nearly', 'crown'])('is cleared by the attempt "%s"', (text) => {
    expect(send(suggested(), { text }).run.rounds[0]!.suggestion).toBeNull();
  });
  it('is replaced by a new suggestion with a new id', () => {
    expect(send(suggested(), { text: 'typo krona' }).run.rounds[0]!.suggestion).toMatchObject({
      id: 'sugg-2',
      answerId: 'krona',
    });
  });
  it('stops fuzzy matching after 3 suggestions', () => {
    let run = opened();
    for (let i = 0; i < 3; i++) run = send(run, { text: 'typo zloty' }).run;
    expect(matchAnswer).toHaveBeenLastCalledWith(expect.anything(), 'typo zloty', { allowFuzzy: true });
    const t = send(run, { text: 'typo zloty' });
    expect(matchAnswer).toHaveBeenLastCalledWith(expect.anything(), 'typo zloty', { allowFuzzy: false });
    expect(t.outcome.status).toBe('unknown');
    expect(t.run.rounds[0]).toMatchObject({ suggestionsUsed: 3, attempts: 4 });
  });
  it('does not accept an answer that content has dropped since', () => {
    const index = indexOf('p0');
    index.answers.delete('zloty');
    const req = { text: '', attemptId: 'attempt-x', suggestionId: 'sugg-1' };
    const t = submitAnswer(suggested(), 0, req, STARTS, { cfg, index, newId: () => 'x' });
    expect(t.outcome.status).toBe('unknown');
  });
});

describe('guesses kept for the owner', () => {
  it('keeps what was not accepted, in order, and never sends it to the browser', () => {
    let run = opened();
    const at = STARTS + 1_000;
    for (const text of [' My moon ', 'nearly', 'typo zloty']) run = send(run, { text }, at).run;
    run = send(run, { text: 'zloty' }, at + 1).run;
    expect(run.rounds[0]!.guesses).toEqual(['My moon', 'nearly', 'typo zloty'].map((text) => ({ text, at })));
    expect(JSON.stringify(toSnapshot(run, at + 1, { maxAttempts: 40 }))).not.toMatch(/My moon|guesses/);
  });

  it('keeps the text left in the box when the clock ends', () => {
    const now = STARTS + 1_000;
    expect(send(opened(), { text: 'moon', final: true }, now).run.rounds[0]!.guesses).toEqual([
      { text: 'moon', at: now },
    ]);
  });

  it('keeps nothing for a right answer, an empty box or a retry', () => {
    expect(send(opened(), { text: 'zloty' }).run.rounds[0]).not.toHaveProperty('guesses');
    expect(send(opened(), { text: '', final: true }).run.rounds[0]).not.toHaveProperty('guesses');
    const once = send(opened(), { text: 'moon', attemptId: 'same' }).run;
    expect(send(once, { text: 'moon', attemptId: 'same' }).run.rounds[0]!.guesses).toHaveLength(1);
  });
});

describe('attempt cap', () => {
  const full = () => {
    let run = opened();
    for (let i = 0; i < 40; i++) {
      const t = send(run, { text: i === 39 ? 'typo zloty' : 'moon' });
      expect(t.outcome.status).not.toBe('locked');
      run = t.run;
    }
    return run;
  };
  it('scores on the 40th attempt', () => {
    let run = opened();
    for (let i = 0; i < 39; i++) run = send(run, { text: 'moon' }).run;
    expect(send(run, { text: 'zloty' }).run.rounds[0]!.result).toMatchObject({ profit: 600, attempts: 40 });
  });
  it.each<[string, Partial<AnswerRequest>]>([
    ['a correct answer', { text: 'zloty' }],
    ['a stale confirmation', { suggestionId: 'sugg-9' }],
  ])('locks the 41st attempt: %s', (_, req) => {
    const t = send(full(), req);
    expect(t).toMatchObject({ changed: true, effects: [], outcome: { status: 'locked' } });
    expect(t.run.rounds[0]).toMatchObject({ status: 'open', attempts: 40, suggestion: null });
    expect(toSnapshot(t.run, STARTS, { maxAttempts: 40 }).current!.attemptsLeft).toBe(0);
  });
  it('lets the pending suggestion be confirmed at the cap', () => {
    const t = send(full(), { suggestionId: 'sugg-1' });
    expect(t.outcome).toEqual({ status: 'accepted' });
    expect(t.run.rounds[0]!.result).toMatchObject({ answerId: 'zloty', viaSuggestion: true, attempts: 40 });
  });
  it('a final request on a locked round closes it without a score', () => {
    const t = send(full(), { text: 'zloty', final: true }, DEADLINE);
    expect(t.outcome).toEqual({ status: 'late' });
    expect(t.run.rounds[0]!.result).toMatchObject({ reason: 'timeout', attempts: 40 });
  });
});

describe('final', () => {
  it('scores an exact match and never asks for fuzzy matching', () => {
    expect(send(opened(), { text: 'zloty', final: true }, DEADLINE + 200).outcome.status).toBe('accepted');
    expect(matchAnswer).toHaveBeenLastCalledWith(expect.anything(), 'zloty', { allowFuzzy: false });
  });
  it.each(['moon', 'typo zloty', 'crown', ''])('closes the round without a match: "%s"', (text) => {
    const t = send(opened(), { text, final: true }, DEADLINE + 200);
    expect(t.outcome).toEqual({ status: 'late' });
    expect(t.run.rounds[0]).toMatchObject({
      status: 'done',
      suggestion: null,
      last: { outcome: { status: 'late' } },
      result: { tier: 'none', profit: 0, reason: 'timeout', typed: null, attempts: 1, resolvedAt: DEADLINE + 200 },
    });
    expect(t.effects.filter((e) => e.type === 'tally')).toEqual([{ type: 'tally', promptId: 'p0', answerId: null }]);
  });
  it('finishes the run on the last round', () => {
    const at = T0 + 6 * 60_000;
    const t = send(start(play(6).run, 6, at).run, { text: 'crown', final: true }, at + 28_000, 6);
    expect(t.run.finishedAt).toBe(at + 28_000);
    expect(t.effects.map((e) => e.type)).toEqual(['tally', 'finish']);
  });
});

describe('idempotent replay', () => {
  it.each<Partial<AnswerRequest>>([
    { text: 'zloty' },
    { text: 'moon' },
    { text: 'nearly' },
    { text: 'crown' },
    { text: 'typo zloty' },
    { text: 'moon', final: true },
  ])('returns the stored outcome and changes nothing: %o', (req) => {
    const first = send(opened(), { ...req, attemptId: 'attempt-same' });
    // Also with other text, and long after the round has ended.
    for (const [text, now] of [
      [req.text, STARTS + 2_000],
      ['dollar', LIMIT + 99_999],
    ] as const) {
      const again = send(first.run, { ...req, text, attemptId: 'attempt-same' }, now);
      expect(again.run).toBe(first.run);
      expect(again).toMatchObject({ outcome: first.outcome, effects: [], changed: false });
    }
  });
  it('survives a settle', () => {
    const first = send(opened(), { text: 'moon', attemptId: 'attempt-same' });
    const settled = settle(first.run, LIMIT + 1, cfg).run;
    expect(send(settled, { text: 'moon', attemptId: 'attempt-same' }, LIMIT + 1)).toMatchObject({
      outcome: { status: 'unknown' },
      changed: false,
    });
  });
  it('replays locked', () => {
    const c = { ...cfg, maxAttempts: 0 };
    const first = send(opened(), { text: 'zloty', attemptId: 'attempt-same' }, STARTS, 0, c);
    expect(send(first.run, { text: 'zloty', attemptId: 'attempt-same' }, STARTS, 0, c)).toMatchObject({
      outcome: { status: 'locked' },
      changed: false,
    });
  });
});

describe('closeRound', () => {
  it.each([T0, DEADLINE, LIMIT])('times an open round out now (%i)', (now) => {
    const t = closeRound(opened(), 0, now, cfg);
    expect(t.run.rounds[0]).toMatchObject({ status: 'done', result: { reason: 'timeout', resolvedAt: now } });
    expect(t.effects).toEqual([{ type: 'tally', promptId: 'p0', answerId: null }]);
  });
  it('gives the same result as settle after the grace', () => {
    const run = opened();
    expect(closeRound(run, 0, LIMIT + 1, cfg)).toEqual(settle(run, LIMIT + 1, cfg));
  });
  it('leaves a done round alone and refuses a pending one', () => {
    const { run } = play(1);
    expect(closeRound(run, 0, T0 * 2, cfg)).toEqual({ run, effects: [], changed: false });
    expect(errorOf(() => closeRound(run, 1, T0, cfg))).toBe('ROUND_NOT_OPEN');
    expect(errorOf(() => closeRound(run, 7, T0, cfg))).toBe('BAD_REQUEST');
  });
  it('finishes the run on the last round', () => {
    const at = T0 + 6 * 60_000;
    const t = closeRound(start(play(6).run, 6, at).run, 6, at + 5_000, cfg);
    expect(t.run.finishedAt).toBe(at + 5_000);
    expect(t.effects.at(-1)).toEqual({ type: 'finish', dayId: '2027-01-15', total: 3600 });
  });
});

describe('toSnapshot', () => {
  const extras = { maxAttempts: 40 };

  it('reports phase and round index over a run', () => {
    const at = (run: RunRecord, now: number) => {
      const s = toSnapshot(run, now, extras);
      return [s.phase, s.roundIndex, s.current?.index ?? null];
    };
    expect(at(fresh(), T0)).toEqual(['idle', 0, null]);
    expect(at(opened(), STARTS - 1)).toEqual(['countdown', 0, 0]);
    expect(at(opened(), STARTS)).toEqual(['answering', 0, 0]);
    expect(at(play(1).run, T0)).toEqual(['idle', 1, null]);
    expect(at(play(7).run, T0)).toEqual(['finished', 7, null]);
  });
  it('sends rank only when finished', () => {
    expect(toSnapshot(play(6).run, T0, extras)).toMatchObject({ rank: null, total: 3600, finishedAt: null });
    expect(toSnapshot(play(7).run, T0, extras)).toMatchObject({ rank: 'hunter', total: 4200, serverNow: T0 });
  });
  it('sends the open round, with the pending suggestion but not its answer id', () => {
    const s = toSnapshot(send(opened(), { text: 'typo zloty' }).run, STARTS, extras);
    expect(s.current).toEqual({
      index: 0,
      startsAt: STARTS,
      deadlineAt: DEADLINE,
      attemptsLeft: 39,
      suggestion: { id: 'sugg-1', display: 'Polish złoty' },
    });
  });
  it('sends an accepted and a missed result without internal fields', () => {
    const [hit] = toSnapshot(play(1, 'ouguiya').run, T0, extras).rounds;
    expect(hit!.result).toEqual({
      tier: 'fattail',
      profit: 1000,
      reason: 'accepted',
      answer: { display: 'Mauritanian ouguiya', fact: 'It divides into fifths.' },
      typed: 'ouguiya',
      viaSuggestion: false,
      elapsedMs: 1_000,
      attempts: 1,
      seed: hash8('p0:ouguiya'),
    });
    const [plain] = toSnapshot(play(1).run, T0, extras).rounds;
    expect(plain!.result!.answer).toEqual({ display: 'Polish złoty' });
    const [miss] = toSnapshot(closeRound(opened(), 0, T0, cfg).run, T0, extras).rounds;
    expect(miss!.result).toMatchObject({ answer: null, typed: null, elapsedMs: null });
  });

  describe('real figures', () => {
    const tally = (run: RunRecord, total: number, counts: Record<string, number>) =>
      toSnapshot(run, T0, { maxAttempts: 40, tallies: new Map([['p0', { total, counts }]]) }).rounds[0]!.result!.tally;

    it('shows the tally from 50 players', () => {
      const { run } = play(1);
      expect(tally(run, 50, { zloty: 7, dollar: 43 })).toEqual({ count: 7, total: 50 });
      expect(tally(run, 49, { zloty: 7 })).toBeUndefined();
      expect(toSnapshot(run, T0, { maxAttempts: 40, tallies: new Map() }).rounds[0]!.result!.tally).toBeUndefined();
    });
    it('counts a daily player at least once, a practice player not at all', () => {
      expect(tally(play(1).run, 60, {})).toEqual({ count: 1, total: 60 });
      expect(tally(play(1, 'zloty', 'practice').run, 60, {})).toEqual({ count: 0, total: 60 });
    });
    it('has no tally on a miss', () => {
      expect(tally(closeRound(opened(), 0, T0, cfg).run, 60, { zloty: 7 })).toBeUndefined();
    });
    it('shows the percentile only on finished daily runs from 100 players', () => {
      const p = (run: RunRecord, sample: number) =>
        toSnapshot(run, T0, { maxAttempts: 40, percentile: { below: 5, sample } }).percentile;
      expect(p(play(7).run, 100)).toEqual({ below: 5, sample: 100 });
      expect(p(play(7).run, 99)).toBeNull();
      expect(p(play(6).run, 100)).toBeNull();
      expect(p(play(7, 'zloty', 'practice').run, 100)).toBeNull();
      expect(toSnapshot(play(7).run, T0, extras).percentile).toBeNull();
    });
  });

  it('never leaks another answer, an internal id or a prompt that has not started', () => {
    const suggested = send(opened(), { text: 'typo zloty' }).run;
    const states: [RunRecord, allowed: string[]][] = [
      [fresh(), []],
      [opened(), []],
      [send(opened(), { text: 'moon' }).run, []],
      [send(opened(), { text: 'nearly' }).run, []],
      [send(opened(), { text: 'crown' }).run, []],
      [suggested, ['zloty']],
      [send(suggested, { text: 'moon' }).run, []],
      [closeRound(suggested, 0, STARTS, cfg).run, []],
      [settle(suggested, LIMIT + 1, cfg).run, []],
      [play(1).run, ['zloty']],
      [start(play(1).run, 1, T0 + 60_000).run, ['zloty']],
      [play(7).run, ['zloty']],
    ];
    const counts = Object.fromEntries(ANSWERS.map((a) => [a.id, 10]));
    const tallies = new Map(IDS.map((id) => [id, { total: 60, counts }]));
    for (const [run, allowed] of states) {
      const json = JSON.stringify(toSnapshot(run, STARTS, { maxAttempts: 40, tallies })).toLowerCase();
      for (const a of ANSWERS.filter((x) => !allowed.includes(x.id))) {
        for (const s of [a.id, a.display, ...a.aliases, a.fact]) {
          if (s) expect(json).not.toContain(s.toLowerCase());
        }
      }
      for (const r of run.rounds.filter((x) => x.status === 'pending')) expect(json).not.toContain(`"${r.promptId}"`);
      for (const s of ['guest-secret', 'guestid', 'answerid', 'promptid', 'version', 'attemptid']) {
        expect(json).not.toContain(s);
      }
    }
  });
});

describe('percentileOf', () => {
  it('counts strictly lower totals, comparing as numbers', () => {
    expect(percentileOf(1000, { total: 10, buckets: { '950': 2, '1000': 3, '1050': 1, '7000': 4 } })).toEqual({
      below: 2,
      sample: 10,
    });
    expect(percentileOf(0, { total: 4, buckets: { '0': 4 } })).toEqual({ below: 0, sample: 4 });
  });
  it('adds this run when the cached histogram does not have it yet', () => {
    expect(percentileOf(4200, { total: 0, buckets: {} })).toEqual({ below: 0, sample: 1 });
    expect(percentileOf(4200, { total: 100, buckets: { '100': 100 } })).toEqual({ below: 100, sample: 101 });
  });
});
