/**
 * Screen lab: puts the real game (reducer, controller, a fake server on demo prompts) into a named state.
 *
 *   const lab = import.meta.env.DEV ? (await import('./state/lab')).labOptions(location.search) : undefined;
 *   useGame(lab)          // undefined (no ?state=) plays against the real API
 *
 * Import it only like that: it must not reach the production bundle.
 *
 * STATE NAMES (?state=…)
 *   Loading   boot · fatal (RETRY works)
 *   Landing   landing · landing-starting · landing-start-failed · landing-rate-limited
 *   Countdown countdown
 *   Round     round (empty box) · round-typing · round-low (4 s left) · round-checking · round-unknown · round-close
 *             round-suggest · round-ambiguous · round-locked · round-retrying · round-rate-limited · round-offline
 *   Zero      closing · closing-down (banner with RETRY, after about 1 s)
 *   Reveal    reveal-none · reveal-consensus · reveal-crowded · reveal-offindex · reveal-edge · reveal-darkpool
 *             reveal-fattail (these animate; add &settled=1 for the end state)
 *             reveal-alias (typed another name) · reveal-starting (Next pressed) · reveal-start-failed
 *   Results   results (just finished) · results-returning ("You have finished today's sheet.") · results-low
 *             results-perfect · results-new-day (midnight has passed)
 *
 * MODIFIERS
 *   &round=1..7   prompt number for countdown, round, closing and reveal states (default 4; prompt 5 has the longest text)
 *   &practice=1   the same state in a practice run
 *   &data=1       real-looking counts: "Named by 12 of 240", percentile, "named by" in the answer sheet
 *   &settled=1    reveal states: animation already over
 *   &live=1       let the clock run. By default time stands still until the next prompt is opened, so a state can be
 *                 studied and photographed; everything else works, and you can play on from any state.
 *
 * On the demo sheet, prompt 4 (capital city) takes: Paris, "Kiev" (another name for Kyiv), "Parris" (suggestion),
 * "Ngerulmudd" (close), "Port" (ambiguous), "zzz" (unknown).
 */
import {
  MAX_ATTEMPTS_PER_ROUND,
  ROUND_MS,
  ROUNDS,
  type ScoringTierId,
  SCORING_TIER_IDS,
  type TierId,
} from '@quantillion/shared';
import { type FakeOptions, FakeServer } from '../api/fake';
import { FAKE_SHEET, type FakePrompt } from '../api/fake-sheet';
import type { TransportResponse } from '../api/transport';
import { type GameController, type GameOptions, REVEAL_GUARD_MS } from './controller';
import type { GameState } from './machine';

/** Sheet No. 12, a Monday afternoon in New York. */
const LAB_TIME = Date.parse('2027-01-04T19:26:35Z');
const HISTORY: TierId[] = ['offindex', 'consensus', 'edge', 'darkpool', 'crowded', 'none', 'fattail'];

class LabClock {
  private startedAt: number | null = null;
  private base = LAB_TIME;

  readonly now = (): number => this.base + (this.startedAt === null ? 0 : Date.now() - this.startedAt);

  run(): void {
    this.startedAt ??= Date.now();
  }

  /** Moves time forward and makes the controller look at the clock at once. */
  jump(ms: number): void {
    this.base += ms;
    document.dispatchEvent(new Event('visibilitychange'));
  }
}

interface Stage {
  game: GameController;
  clock: LabClock;
  server: FakeServer;
  prompt: FakePrompt;
}

interface Scenario {
  server?: Omit<FakeOptions, 'now' | 'mode' | 'done'>;
  /** Rounds already played. Default: those before &round. */
  done?: TierId[];
  /** Runs after the page has loaded its session. */
  script?: (stage: Stage) => void | Promise<void>;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function until(game: GameController, test: (s: GameState) => boolean): Promise<void> {
  return new Promise((resolve) => {
    if (test(game.getState())) {
      resolve();
      return;
    }
    const stop = game.subscribe(() => {
      if (!test(game.getState())) return;
      stop();
      resolve();
    });
  });
}

const isStart = (path: string) => path.endsWith('/start');
const isAnswer = (path: string) => path.endsWith('/answer');
const OPEN = { elapsedMs: 10_600 };
const GATEWAY_429: TransportResponse = { status: 429, body: undefined };

const firstOf = (prompt: FakePrompt, tier: ScoringTierId) => prompt.answers.find((a) => a.tier === tier)!;
/** The last letter typed twice. */
const typo = (text: string) => text + text.slice(-1);

/** Types a text and presses Enter. */
function enter(text: (prompt: FakePrompt) => string) {
  return ({ game, prompt }: Stage) => {
    game.setInput(text(prompt));
    game.submit();
  };
}

/** Fails the first request that matches, then handles the rest normally. */
function once(match: (path: string) => boolean, fault: 'network' | TransportResponse): FakeOptions['fault'] {
  let used = false;
  return ({ path }) => {
    if (used || !match(path)) return undefined;
    used = true;
    return fault;
  };
}

/** Never answers requests that match. */
const hang =
  (match: (path: string) => boolean): FakeOptions['fault'] =>
  ({ path }) =>
    match(path) ? 'hang' : undefined;

async function pressNext({ game }: Stage): Promise<void> {
  await sleep(REVEAL_GUARD_MS + 20);
  game.advance();
}

const round = (script?: Scenario['script'], fault?: FakeOptions['fault']): Scenario => ({
  server: { open: OPEN, fault },
  script,
});

const reveals = Object.fromEntries(
  SCORING_TIER_IDS.map((tier) => [`reveal-${tier}`, round(enter((p) => firstOf(p, tier).display))]),
);

/** Scenarios are built per use: some faults count requests. */
const scenarios = (): Record<string, Scenario> => ({
  boot: { server: { fault: hang((p) => p === '/session') } },
  // React StrictMode loads twice, so this fails until the first RETRY instead of once.
  fatal: {
    server: { fault: ({ path }) => (path === '/session' ? 'network' : undefined) },
    script: async ({ game, server }) => {
      await until(game, (s) => s.phase === 'fatal');
      server.fault = undefined;
    },
  },

  landing: { done: [] },
  'landing-starting': { done: [], server: { fault: hang(isStart) }, script: ({ game }) => game.start() },
  'landing-start-failed': {
    done: [],
    server: { fault: once(isStart, 'network') },
    script: ({ game }) => game.start(),
  },
  'landing-rate-limited': {
    done: [],
    server: { fault: once((p) => p === '/runs', GATEWAY_429) },
    script: ({ game }) => game.start(),
  },

  countdown: { server: { open: { elapsedMs: -2_400 } } },

  round: round(),
  'round-typing': round(({ game, prompt }) => game.setInput(firstOf(prompt, 'edge').display.slice(0, 4))),
  'round-low': { server: { open: { elapsedMs: ROUND_MS - 3_600 } } },
  'round-checking': round(
    enter((p) => firstOf(p, 'edge').display),
    hang(isAnswer),
  ),
  'round-unknown': round(enter(() => 'zzz')),
  'round-close': round(enter((p) => typo(firstOf(p, 'fattail').display))),
  'round-suggest': round(
    enter((p) => typo(p.answers.find((a) => a.display.length > 4 && a.tier !== 'fattail')!.display)),
  ),
  'round-ambiguous': round(enter((p) => p.ambiguous.text)),
  'round-locked': {
    server: { open: { ...OPEN, attempts: MAX_ATTEMPTS_PER_ROUND - 1 } },
    script: async ({ game }) => {
      game.setInput('zzz');
      game.submit();
      await until(game, (s) => s.feedback.kind === 'unknown');
      game.submit();
    },
  },
  'round-retrying': round(
    enter((p) => firstOf(p, 'edge').display),
    (() => {
      const first = once(isAnswer, 'network');
      return (req) => first?.(req) ?? (isAnswer(req.path) ? 'hang' : undefined);
    })(),
  ),
  'round-rate-limited': round(
    enter((p) => firstOf(p, 'edge').display),
    once(isAnswer, GATEWAY_429),
  ),
  'round-offline': round(() => {
    window.dispatchEvent(new Event('offline'));
  }),

  closing: round(
    ({ clock }) => clock.jump(ROUND_MS - OPEN.elapsedMs),
    hang((p) => p.endsWith('/close')),
  ),
  'closing-down': round(
    async (stage) => {
      enter(() => 'zzz')(stage);
      await until(stage.game, (s) => s.net === 'retrying');
      // Past the server's grace period, so that RETRY finds a settled round.
      stage.clock.jump(ROUND_MS);
      await until(stage.game, (s) => s.net === 'down');
      stage.server.fault = undefined;
    },
    ({ path }) => (isAnswer(path) ? 'network' : undefined),
  ),

  ...reveals,
  'reveal-none': round(({ clock }) => clock.jump(ROUND_MS - OPEN.elapsedMs)),
  'reveal-alias': round(enter((p) => p.answers.find((a) => a.aka.length > 0 && a.tier !== 'consensus')!.aka[0]!)),
  'reveal-starting': {
    server: { open: OPEN, fault: hang(isStart) },
    script: async (stage) => {
      enter((p) => firstOf(p, 'darkpool').display)(stage);
      await until(stage.game, (s) => s.phase === 'reveal');
      stage.game.revealDone();
      await pressNext(stage);
    },
  },
  'reveal-start-failed': {
    server: { open: OPEN, fault: once(isStart, 'network') },
    script: async (stage) => {
      enter((p) => firstOf(p, 'darkpool').display)(stage);
      await until(stage.game, (s) => s.phase === 'reveal');
      stage.game.revealDone();
      await pressNext(stage);
    },
  },

  results: {
    done: HISTORY.slice(0, ROUNDS - 1),
    server: { open: OPEN },
    script: async (stage) => {
      enter((p) => firstOf(p, 'fattail').display)(stage);
      await until(stage.game, (s) => s.phase === 'reveal');
      stage.game.revealDone();
      await pressNext(stage);
    },
  },
  'results-returning': { done: HISTORY },
  'results-low': { done: ['consensus', 'none', 'none', 'crowded', 'consensus', 'none', 'none'] },
  'results-perfect': { done: Array.from({ length: ROUNDS }, (): TierId => 'fattail') },
  'results-new-day': {
    done: HISTORY,
    script: ({ game, clock }) => clock.jump(game.getState().day!.resetsAt - clock.now() + 1_000),
  },
});

export const LAB_STATES: readonly string[] = Object.keys(scenarios());

/** Options for useGame, or undefined when the URL names no state. */
export function labOptions(search: string): GameOptions | undefined {
  const params = new URLSearchParams(search);
  const name = params.get('state');
  if (name === null) return undefined;
  const scenario = scenarios()[name];
  if (!scenario) throw new Error(`Unknown lab state "${name}". Use one of: ${LAB_STATES.join(', ')}`);
  const flag = (key: string) => params.get(key) === '1';

  // Round 7 has no next prompt to open.
  const last = name.startsWith('reveal-start') ? ROUNDS - 1 : ROUNDS;
  const number = Math.min(last, Math.max(1, Number.parseInt(params.get('round') ?? '4', 10) || 4));
  const done = scenario.done ?? HISTORY.slice(0, number - 1);
  const clock = new LabClock();
  if (flag('live')) clock.run();

  const { fault, ...rest } = scenario.server ?? {};
  const server = new FakeServer({
    ...rest,
    now: clock.now,
    mode: flag('practice') ? 'practice' : 'daily',
    done,
    latencyMs: 60,
    fault,
    ...(flag('data') && { tally: { count: 12, total: 240 }, percentile: { below: 1034, sample: 1240 } }),
  });
  return {
    holdRequests: true,
    now: clock.now,
    transport: {
      request(req) {
        const { pathname } = new URL(req.path, 'http://lab');
        if (isStart(pathname)) clock.run();
        return server.request(req);
      },
    },
    async script(game) {
      await until(game, (s) => (name === 'fatal' ? s.phase === 'fatal' : s.phase !== 'boot'));
      const prompt = FAKE_SHEET[Math.min(done.length, ROUNDS - 1)]!;
      await scenario.script?.({ game, clock, server, prompt });
      if (flag('settled')) {
        await until(game, (s) => s.phase === 'reveal');
        game.revealDone();
      }
    },
  };
}
