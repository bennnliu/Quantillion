import {
  type AnswerRequest,
  type AnswerResponse,
  COUNTDOWN_MS,
  dayIdFor,
  ERROR_CODES,
  type ErrorCode,
  GRACE_MS,
  hash8,
  MAX_ANSWER_CHARS,
  MAX_ATTEMPTS_PER_ROUND,
  MAX_SUGGESTIONS_PER_ROUND,
  nextResetAt,
  type Percentile,
  type PublicConfig,
  rankFor,
  ROUND_MS,
  ROUNDS,
  type RoundResult,
  type RunMode,
  type RunSnapshot,
  type ScoringTierId,
  sheetNoFor,
  type SheetResponse,
  type TallyView,
  type TierId,
  TIERS,
} from '@quantillion/shared';
import { FAKE_SHEET, type FakeAnswer, type FakePrompt } from './fake-sheet';
import type { Transport, TransportRequest, TransportResponse } from './transport';

/**
 * An in-memory server with the API contract of PLAN-types.md section 3, on demo prompts. For tests and the lab only:
 * never import it from code that reaches the production bundle. Matching is a rough copy of the real rules.
 */
export interface FakeOptions {
  now?: () => number;
  /** Rounds already played in the run, by tier. */
  done?: TierId[];
  /** Opens the next round. elapsedMs counts from the clock start: negative during the countdown. */
  open?: { elapsedMs: number; attempts?: number };
  /** practice: today's daily run is finished and `done`/`open` describe a practice run. */
  mode?: RunMode;
  tally?: TallyView;
  percentile?: Percentile;
  latencyMs?: number;
  /**
   * Scripted faults, asked before each request is handled. 'hang' never answers, 'network' rejects,
   * 'lost' handles the request and then drops the reply, a response replaces the handling.
   */
  fault?: (req: TransportRequest) => 'hang' | 'network' | 'lost' | TransportResponse | undefined;
}

interface FakeRound {
  prompt: FakePrompt;
  status: 'pending' | 'open' | 'done';
  startsAt: number;
  attempts: number;
  suggestionsUsed: number;
  suggestion: { id: string; answer: FakeAnswer } | null;
  last: { attemptId: string; response: AnswerResponse | null };
  result: RoundResult | null;
  resolvedAt: number;
}

interface FakeRun {
  runId: string;
  mode: RunMode;
  dayId: string;
  createdAt: number;
  rounds: FakeRound[];
}

class FakeError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly run?: RunSnapshot,
  ) {
    super(code);
  }
}

const FINISHED_DAY: TierId[] = ['edge', 'consensus', 'offindex', 'darkpool', 'none', 'edge', 'fattail'];

const norm = (text: string) =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** One insertion, deletion or substitution apart. */
function nearlyEqual(a: string, b: string): boolean {
  if (a[0] !== b[0] || Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [restA, restB] = [a.slice(i), b.slice(i)];
  return restA.slice(1) === restB.slice(1) || restA.slice(1) === restB || restA === restB.slice(1);
}

export class FakeServer implements Transport {
  /** Every request received, for assertions. */
  readonly requests: TransportRequest[] = [];
  readonly config: PublicConfig = {
    rounds: ROUNDS,
    roundMs: ROUND_MS,
    countdownMs: COUNTDOWN_MS,
    maxAnswerChars: MAX_ANSWER_CHARS,
    standalone: false,
    version: 'fake',
  };
  fault: FakeOptions['fault'];
  /** Moves the server's clock against the device's. */
  skew = 0;
  private readonly now: () => number;
  private readonly runs = new Map<string, FakeRun>();
  private practiceId: string | null = null;
  private nextId = 1;

  constructor(private readonly options: FakeOptions = {}) {
    const now = options.now ?? Date.now;
    this.now = () => now() + this.skew;
    this.fault = options.fault;
    const { mode = 'daily', done = [], open } = options;
    if (mode === 'practice') this.seed('daily', FINISHED_DAY);
    if (mode === 'practice' || done.length || open) this.seed(mode, done, open);
  }

  /** A restart of the memory store: every run is gone. */
  forget(): void {
    this.runs.clear();
    this.practiceId = null;
  }

  async request(req: TransportRequest): Promise<TransportResponse> {
    this.requests.push(req);
    const fault = this.fault?.(req);
    if (this.options.latencyMs) await new Promise((resolve) => setTimeout(resolve, this.options.latencyMs));
    if (fault === 'network') throw new TypeError('Failed to fetch');
    if (fault === 'hang') {
      return new Promise((_, reject) => {
        req.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
    }
    if (typeof fault === 'object') return fault;
    let res: TransportResponse;
    try {
      res = { status: 200, body: this.handle(req) };
    } catch (err) {
      if (!(err instanceof FakeError)) throw err;
      const { code, run } = err;
      res = {
        status: ERROR_CODES[code],
        body: { error: { code, message: code }, ...(run && { run }), serverNow: this.now() },
      };
    }
    if (fault === 'lost') throw new TypeError('Failed to fetch');
    // A copy, as over the wire: the client must not see later changes.
    return { status: res.status, body: structuredClone(res.body) };
  }

  private handle({ method, path, body }: TransportRequest): unknown {
    for (const run of this.runs.values()) this.settle(run);
    if (path === '/health') return { ok: true, serverNow: this.now() };
    if (path === '/session') return this.session();
    if (path === '/runs' && method === 'POST') return this.create((body as { mode: RunMode }).mode);
    const [, , runId = '', , n = '', action] = path.split('/');
    const run = this.runs.get(runId);
    if (!run) throw new FakeError('NOT_FOUND');
    if (!action) return this.snapshot(run);
    const index = Number(n);
    if (action === 'start') return this.start(run, index);
    if (action === 'close') return this.close(run, index);
    if (action === 'sheet') return this.sheet(run, index);
    return this.answer(run, index, body as AnswerRequest);
  }

  /* ---------- Routes ---------- */

  private session() {
    const now = this.now();
    const dayId = dayIdFor(now);
    const daily = this.runs.get(`d-${dayId}`);
    const practice = this.practiceId ? this.runs.get(this.practiceId) : undefined;
    return {
      serverNow: now,
      day: { dayId, sheetNo: sheetNoFor(dayId), resetsAt: nextResetAt(now) },
      config: this.config,
      daily: daily ? this.snapshot(daily) : null,
      practice: practice?.rounds.some((r) => r.status !== 'done') ? this.snapshot(practice) : null,
    };
  }

  private create(mode: RunMode): RunSnapshot {
    const daily = this.runs.get(`d-${dayIdFor(this.now())}`);
    if (mode === 'daily') return this.snapshot(daily ?? this.add('daily'));
    if (!daily?.rounds.every((r) => r.status === 'done')) throw new FakeError('DAILY_NOT_FINISHED');
    return this.snapshot(this.add('practice'));
  }

  private start(run: FakeRun, n: number): RunSnapshot {
    const round = run.rounds[n]!;
    if (round.status !== 'open') {
      const first = run.rounds.findIndex((r) => r.status !== 'done');
      if (first !== n) throw new FakeError('ROUND_NOT_AVAILABLE', this.snapshot(run));
      round.status = 'open';
      round.startsAt = this.now() + this.config.countdownMs;
    }
    return this.snapshot(run);
  }

  private close(run: FakeRun, n: number): RunSnapshot {
    const round = run.rounds[n]!;
    if (round.status === 'pending') throw new FakeError('ROUND_NOT_OPEN', this.snapshot(run));
    this.refuseEarly(run, round);
    if (round.status === 'open') this.resolve(round, null, null);
    return this.snapshot(run);
  }

  private answer(run: FakeRun, n: number, req: AnswerRequest): AnswerResponse {
    const round = run.rounds[n]!;
    if (round.last.response && round.last.attemptId === req.attemptId) return round.last.response;
    if (round.status === 'done' && round.result?.reason === 'timeout') return this.settled(run, round, 'late');
    if (round.status !== 'open') throw new FakeError('ROUND_NOT_OPEN', this.snapshot(run));
    if (req.final) this.refuseEarly(run, round);
    const response = this.judge(run, round, req);
    round.last = { attemptId: req.attemptId, response };
    return response;
  }

  /** Only the server's own clock ends a round. */
  private refuseEarly(run: FakeRun, round: FakeRound): void {
    if (round.status !== 'open' || this.now() >= round.startsAt + this.config.roundMs) return;
    throw new FakeError('ROUND_NOT_AVAILABLE', this.snapshot(run));
  }

  private judge(run: FakeRun, round: FakeRound, req: AnswerRequest): AnswerResponse {
    const serverNow = this.now();
    if (round.attempts >= MAX_ATTEMPTS_PER_ROUND) return { status: 'locked', attemptsLeft: 0, serverNow };
    round.attempts++;
    const reply = { attemptsLeft: MAX_ATTEMPTS_PER_ROUND - round.attempts, serverNow };
    const pending = round.suggestion;
    round.suggestion = null;
    if (req.suggestionId) {
      if (pending?.id !== req.suggestionId) return { status: 'unknown', ...reply };
      this.resolve(round, pending.answer, null, true);
      return this.settled(run, round, 'accepted');
    }
    const { answers, ambiguous } = round.prompt;
    const key = norm(req.text);
    const hit = answers.find((a) => [a.display, ...a.aka].some((name) => norm(name) === key));
    if (hit) {
      this.resolve(round, hit, req.text.trim());
      return this.settled(run, round, 'accepted');
    }
    if (req.final) {
      this.resolve(round, null, null);
      return this.settled(run, round, 'late');
    }
    if (key === norm(ambiguous.text)) return { status: 'ambiguous', options: ambiguous.options, ...reply };
    const near = answers.find((a) => nearlyEqual(norm(a.display), key));
    if (!near || round.suggestionsUsed >= MAX_SUGGESTIONS_PER_ROUND) return { status: 'unknown', ...reply };
    if (near.tier === 'fattail') return { status: 'close', ...reply };
    round.suggestion = { id: `suggestion-${this.nextId++}`, answer: near };
    round.suggestionsUsed++;
    return { status: 'suggest', suggestion: { id: round.suggestion.id, display: near.display }, ...reply };
  }

  private sheet(run: FakeRun, index: number): SheetResponse {
    if (run.rounds.some((r) => r.status !== 'done')) throw new FakeError('RUN_NOT_FINISHED');
    const { prompt, result } = run.rounds[index]!;
    const { answers, ambiguous: _, ...pub } = prompt;
    const tierCounts: Record<ScoringTierId, number> = {
      consensus: 0,
      crowded: 0,
      offindex: 0,
      edge: 0,
      darkpool: 0,
      fattail: 0,
    };
    for (const a of answers) tierCounts[a.tier]++;
    const { tally } = this.options;
    return {
      index,
      prompt: pub,
      answers: answers
        .map((a) => {
          const yours = a.display === result?.answer?.display;
          return {
            display: a.display,
            tier: a.tier,
            profit: TIERS[a.tier].profit,
            ...(a.fact && { fact: a.fact }),
            ...(tally && { count: yours ? tally.count : Number.parseInt(hash8(a.display), 16) % 40 }),
            ...(yours && { yours }),
          };
        })
        .sort((a, b) => TIERS[b.tier].order - TIERS[a.tier].order || a.display.localeCompare(b.display)),
      tierCounts,
      total: tally?.total ?? null,
      serverNow: this.now(),
    };
  }

  /* ---------- Runs ---------- */

  private add(mode: RunMode): FakeRun {
    const createdAt = this.now();
    const dayId = dayIdFor(createdAt);
    const runId = mode === 'daily' ? `d-${dayId}` : `p-${String(this.nextId++).padStart(22, '0')}`;
    const rounds = FAKE_SHEET.map(
      (prompt): FakeRound => ({
        prompt,
        status: 'pending',
        startsAt: 0,
        attempts: 0,
        suggestionsUsed: 0,
        suggestion: null,
        last: { attemptId: '', response: null },
        result: null,
        resolvedAt: 0,
      }),
    );
    const run: FakeRun = { runId, mode, dayId, createdAt, rounds };
    this.runs.set(runId, run);
    if (mode === 'practice') this.practiceId = runId;
    return run;
  }

  private seed(mode: RunMode, done: TierId[], open?: FakeOptions['open']): void {
    const run = this.add(mode);
    done.forEach((tier, i) => {
      const round = run.rounds[i]!;
      const answer = round.prompt.answers.find((a) => a.tier === tier) ?? null;
      round.startsAt = this.now() - 9_300;
      round.attempts = 1;
      this.resolve(round, answer, answer?.display ?? null);
    });
    const next = run.rounds[done.length];
    if (open && next) {
      next.status = 'open';
      next.startsAt = this.now() - open.elapsedMs;
      next.attempts = open.attempts ?? 0;
    }
  }

  private settle(run: FakeRun): void {
    for (const round of run.rounds) {
      const deadline = round.startsAt + this.config.roundMs;
      if (round.status === 'open' && this.now() > deadline + GRACE_MS) this.resolve(round, null, null);
    }
  }

  private resolve(round: FakeRound, answer: FakeAnswer | null, typed: string | null, viaSuggestion = false): void {
    const now = this.now();
    const tier = answer?.tier ?? 'none';
    const { tally } = this.options;
    round.status = 'done';
    round.resolvedAt = now;
    round.suggestion = null;
    round.result = {
      tier,
      profit: TIERS[tier].profit,
      reason: answer ? 'accepted' : 'timeout',
      answer: answer && { display: answer.display, ...(answer.fact && { fact: answer.fact }) },
      typed,
      viaSuggestion,
      elapsedMs: answer ? Math.min(this.config.roundMs, Math.max(0, now - round.startsAt)) : null,
      attempts: round.attempts,
      seed: hash8(`${round.prompt.id}:${answer?.display ?? 'none'}`),
      ...(tally && answer && { tally }),
    };
  }

  private settled(run: FakeRun, round: FakeRound, status: 'accepted' | 'late'): AnswerResponse {
    return { status, result: round.result!, run: this.snapshot(run), serverNow: this.now() };
  }

  private snapshot(run: FakeRun): RunSnapshot {
    const now = this.now();
    const open = run.rounds.findIndex((r) => r.status === 'open');
    const pending = run.rounds.findIndex((r) => r.status !== 'done');
    const finished = pending === -1;
    const current = run.rounds[open];
    const total = run.rounds.reduce((sum, r) => sum + (r.result?.profit ?? 0), 0);
    let phase: RunSnapshot['phase'] = 'idle';
    if (finished) phase = 'finished';
    else if (current) phase = now < current.startsAt ? 'countdown' : 'answering';
    return {
      runId: run.runId,
      mode: run.mode,
      dayId: run.dayId,
      sheetNo: run.mode === 'daily' ? sheetNoFor(run.dayId) : null,
      phase,
      roundIndex: finished ? ROUNDS : pending,
      rounds: run.rounds.map((r, index) => {
        const { answers: _a, ambiguous: _b, ...pub } = r.prompt;
        return { index, status: r.status, prompt: r.status === 'pending' ? null : pub, result: r.result };
      }),
      total,
      rank: finished ? rankFor(total).id : null,
      current: current
        ? {
            index: open,
            startsAt: current.startsAt,
            deadlineAt: current.startsAt + this.config.roundMs,
            attemptsLeft: Math.max(0, MAX_ATTEMPTS_PER_ROUND - current.attempts),
            suggestion: current.suggestion && {
              id: current.suggestion.id,
              display: current.suggestion.answer.display,
            },
          }
        : null,
      percentile: finished && run.mode === 'daily' ? (this.options.percentile ?? null) : null,
      createdAt: run.createdAt,
      finishedAt: finished ? Math.max(...run.rounds.map((r) => r.resolvedAt)) : null,
      serverNow: now,
    };
  }
}
