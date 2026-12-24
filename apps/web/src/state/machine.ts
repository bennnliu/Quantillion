import {
  type AnswerResponse,
  type DayInfo,
  MAX_ANSWER_CHARS,
  type PromptPublic,
  type PublicConfig,
  ROUND_MS,
  COUNTDOWN_MS,
  ROUNDS,
  type RoundResult,
  type RunMode,
  type RunSnapshot,
  type SessionResponse,
  type SuggestionView,
} from '@quantillion/shared';
import { isBlank } from './blank';

/**
 * Presentation state on top of the server snapshot. `reduce` is pure; the controller performs every effect.
 *
 * starting: a start request is out. The screen named by `startingFrom` stays up until it succeeds.
 * closing: the clock is at zero and the round is being settled.
 */
export type Phase =
  'boot' | 'fatal' | 'landing' | 'starting' | 'countdown' | 'answering' | 'closing' | 'reveal' | 'results';

export type RestingPhase = 'landing' | 'reveal' | 'results';

/** `text` is always what the player submitted, not what the box holds now. */
export type Feedback =
  | { kind: 'none' }
  /** slow turns true after 400 ms: only then show "Checking…". */
  | { kind: 'checking'; text: string; slow: boolean }
  | { kind: 'unknown'; text: string }
  | { kind: 'close'; text: string }
  | { kind: 'suggest'; text: string; suggestion: SuggestionView }
  | { kind: 'ambiguous'; text: string; options: string[] }
  | { kind: 'locked' };

/** ok; retrying: "Connection lost. Retrying…"; down: the banner with RETRY. */
export type NetState = 'ok' | 'retrying' | 'down';

/** start: "Couldn't open the prompt. Try again."; rate: "Too many requests. Wait a moment and try again." */
export type GameError = 'start' | 'rate';

/**
 * Why the player is not where they were. lost: the server no longer has the run. newDay: midnight in New York passed.
 */
export type Notice = 'lost' | 'newDay';

export interface GameState {
  phase: Phase;
  day: DayInfo | null;
  config: PublicConfig;
  /** The run on screen. null on landing (and before the first start). */
  run: RunSnapshot | null;
  /** The latest daily run seen, for "BACK TO TODAY'S RESULT" while a practice run is on screen. */
  daily: RunSnapshot | null;
  /** Index of the round on screen, 0..6. */
  round: number;
  startingFrom: RestingPhase | null;
  /** Controlled value of the one text input. */
  input: string;
  /** Texts the server has refused this round. None of them is an exact match. */
  rejected: string[];
  feedback: Feedback;
  /** The answer request in flight. */
  pending: { attemptId: string; text: string } | null;
  /** false once the reveal animation has ended or been skipped. */
  animating: boolean;
  /** Pass to Skyline and TowerHero: a change finishes the running animation. */
  skipToken: number;
  /** Goes up when the strip should nudge (empty or unknown answer). */
  nudge: number;
  net: NetState;
  /** RETRY on the "Connection lost" banner was pressed and has no answer yet. */
  reconnecting: boolean;
  /** The browser reports no network. */
  offline: boolean;
  error: GameError | null;
  /** One sentence for a screen the player did not ask for. Gone with the next start. */
  notice: Notice | null;
  /** The page opened on a daily run that was already finished: "You have finished today's sheet." */
  alreadyPlayed: boolean;
  /** Midnight in New York has passed since `day` was fetched. Results can offer the new sheet. */
  newDay: boolean;
}

export type GameEvent =
  | { type: 'BOOT' }
  | { type: 'SESSION_OK'; session: SessionResponse; notice?: Notice | null }
  | { type: 'SESSION_FAIL' }
  | { type: 'START' }
  | { type: 'START_FAIL'; error: GameError }
  /** Redraw from the server. Used for start, close, retry and conflicts. */
  | { type: 'SNAPSHOT'; run: RunSnapshot }
  | { type: 'CLOCK_OPEN' }
  | { type: 'CLOCK_ZERO' }
  | { type: 'INPUT'; text: string }
  | { type: 'DISMISS' }
  | { type: 'NUDGE' }
  | { type: 'SEND'; attemptId: string; text: string }
  | { type: 'SLOW'; attemptId: string }
  | { type: 'RESPONSE'; attemptId: string; response: AnswerResponse }
  | { type: 'SEND_FAIL'; attemptId: string; error: GameError | null }
  | { type: 'NET'; net: NetState }
  | { type: 'RECONNECT' }
  | { type: 'OFFLINE'; offline: boolean }
  | { type: 'ANIM_END' }
  | { type: 'SKIP' }
  | { type: 'SHOW_RESULTS' }
  | { type: 'SHOW_DAILY' }
  | { type: 'NEW_DAY' };

const NONE: Feedback = { kind: 'none' };

export const initialState: GameState = {
  phase: 'boot',
  day: null,
  config: {
    rounds: ROUNDS,
    roundMs: ROUND_MS,
    countdownMs: COUNTDOWN_MS,
    maxAnswerChars: MAX_ANSWER_CHARS,
    standalone: false,
    version: '',
  },
  run: null,
  daily: null,
  round: 0,
  startingFrom: null,
  input: '',
  rejected: [],
  feedback: NONE,
  pending: null,
  animating: false,
  skipToken: 0,
  nudge: 0,
  net: 'ok',
  reconnecting: false,
  offline: false,
  error: null,
  notice: null,
  alreadyPlayed: false,
  newDay: false,
};

const isPlaying = (s: GameState) => s.phase === 'countdown' || s.phase === 'answering' || s.phase === 'closing';

/** Clears everything that belongs to one round. */
const freshRound = { input: '', rejected: [], feedback: NONE, pending: null, startingFrom: null, animating: false };

function lastDone(run: RunSnapshot): number {
  return run.rounds.reduce((last, r) => (r.status === 'done' ? r.index : last), -1);
}

/** Shows a server snapshot. */
export function resume(state: GameState, run: RunSnapshot): GameState {
  const base: GameState = {
    ...state,
    run,
    daily: run.mode === 'daily' ? run : state.daily,
    net: 'ok',
    reconnecting: false,
    error: null,
  };
  const sameRun = state.run?.runId === run.runId;

  if (run.current) {
    const { index, suggestion, attemptsLeft } = run.current;
    const phase = run.phase === 'answering' ? 'answering' : 'countdown';
    // The same round continues: keep what the player has typed.
    if (sameRun && isPlaying(state) && state.round === index) {
      return { ...base, phase, pending: null, feedback: state.feedback.kind === 'checking' ? NONE : state.feedback };
    }
    let feedback: Feedback = NONE;
    if (attemptsLeft === 0) feedback = { kind: 'locked' };
    else if (suggestion) feedback = { kind: 'suggest', text: '', suggestion };
    // Text typed while the start request was out belongs to this round.
    const input = state.phase === 'starting' ? state.input : '';
    return { ...base, ...freshRound, phase, round: index, input, feedback };
  }

  // The round on screen was settled: show its reveal, even when that also finished the run.
  if (sameRun && isPlaying(state) && run.rounds[state.round]?.status === 'done' && lastDone(run) === state.round) {
    return reveal(base, run);
  }
  if (run.phase === 'finished') {
    return { ...base, ...freshRound, phase: 'results', round: ROUNDS - 1 };
  }
  const done = lastDone(run);
  if (done >= 0) return { ...base, ...freshRound, phase: 'reveal', round: done };
  if (run.mode === 'daily') return { ...base, ...freshRound, phase: 'landing', run: null, round: 0 };
  // A practice run with nothing opened yet: the controller opens round 1.
  return { ...base, ...freshRound, phase: 'starting', startingFrom: 'results', run: state.daily ?? run, round: 0 };
}

function reveal(state: GameState, run: RunSnapshot): GameState {
  return {
    ...state,
    ...freshRound,
    phase: 'reveal',
    run,
    daily: run.mode === 'daily' ? run : state.daily,
    animating: true,
    net: 'ok',
    error: null,
  };
}

/** The run that decides the first screen (PLAN.md 1.10). */
export function runToResume(session: SessionResponse): RunSnapshot | null {
  const { daily, practice } = session;
  if (practice && daily?.finishedAt != null && practice.createdAt >= daily.finishedAt) return practice;
  return daily;
}

function onResponse(state: GameState, res: AnswerResponse): GameState {
  const sent = state.pending;
  if (!sent) return state;
  if (res.status === 'accepted' || res.status === 'late') return reveal(state, res.run);

  const current = state.run?.current;
  const next: GameState = {
    ...state,
    run: state.run && current ? { ...state.run, current: { ...current, attemptsLeft: res.attemptsLeft } } : state.run,
    pending: null,
    net: 'ok',
    error: null,
    rejected: state.rejected.includes(sent.text) ? state.rejected : [...state.rejected, sent.text],
  };
  // After zero nothing is suggested or explained: the round is only being settled.
  if (state.phase === 'closing') return { ...next, feedback: NONE };
  const { text } = sent;
  switch (res.status) {
    case 'unknown':
      return { ...next, feedback: { kind: 'unknown', text }, nudge: state.nudge + 1 };
    case 'close':
      return { ...next, feedback: { kind: 'close', text } };
    case 'suggest':
      // The box has changed since: Enter must submit the new text, so do not arm the confirmation.
      if (state.input.trim() !== text) return { ...next, feedback: { kind: 'close', text } };
      return { ...next, feedback: { kind: 'suggest', text, suggestion: res.suggestion } };
    case 'ambiguous':
      return { ...next, feedback: { kind: 'ambiguous', text, options: res.options } };
    case 'locked':
      return { ...next, feedback: { kind: 'locked' } };
  }
}

export function reduce(state: GameState, event: GameEvent): GameState {
  switch (event.type) {
    case 'BOOT':
      return { ...initialState, offline: state.offline, skipToken: state.skipToken, nudge: state.nudge };

    case 'SESSION_OK': {
      const { day, config, daily } = event.session;
      const base: GameState = {
        ...state,
        ...freshRound,
        day,
        config,
        daily,
        run: null,
        round: 0,
        net: 'ok',
        reconnecting: false,
        error: null,
        notice: event.notice ?? null,
        newDay: false,
      };
      const run = runToResume(event.session);
      if (!run) return { ...base, phase: 'landing' };
      return { ...resume(base, run), alreadyPlayed: run.mode === 'daily' && run.phase === 'finished' };
    }

    case 'SESSION_FAIL':
      return { ...state, phase: 'fatal' };

    case 'START':
      if (state.phase !== 'landing' && state.phase !== 'reveal' && state.phase !== 'results') return state;
      return { ...state, ...freshRound, phase: 'starting', startingFrom: state.phase, error: null, notice: null };

    case 'START_FAIL':
      if (state.phase !== 'starting') return state;
      return { ...state, ...freshRound, phase: state.startingFrom ?? 'landing', error: event.error };

    case 'SNAPSHOT':
      return resume(state, event.run);

    case 'CLOCK_OPEN':
      return state.phase === 'countdown' ? { ...state, phase: 'answering' } : state;

    case 'CLOCK_ZERO':
      if (state.phase !== 'answering') return state;
      return { ...state, phase: 'closing', feedback: NONE, error: null };

    case 'INPUT': {
      const typing = state.phase === 'starting' || state.phase === 'countdown' || state.phase === 'answering';
      if (!typing || state.feedback.kind === 'locked') return state;
      const text = event.text.slice(0, state.config.maxAnswerChars);
      if (text === state.input) return state;
      // Any edit cancels a suggestion. Other messages stay until the next submission.
      return { ...state, input: text, feedback: state.feedback.kind === 'suggest' ? NONE : state.feedback };
    }

    case 'DISMISS':
      return state.feedback.kind === 'suggest' ? { ...state, feedback: NONE } : state;

    case 'NUDGE':
      return { ...state, nudge: state.nudge + 1 };

    case 'SEND': {
      if (state.phase !== 'answering' && state.phase !== 'closing') return state;
      const { attemptId, text } = event;
      return {
        ...state,
        pending: { attemptId, text },
        error: null,
        feedback: state.phase === 'answering' ? { kind: 'checking', text, slow: false } : NONE,
      };
    }

    case 'SLOW':
      if (state.pending?.attemptId !== event.attemptId || state.feedback.kind !== 'checking') return state;
      return { ...state, feedback: { ...state.feedback, slow: true } };

    case 'RESPONSE':
      return state.pending?.attemptId === event.attemptId ? onResponse(state, event.response) : state;

    case 'SEND_FAIL':
      if (state.pending?.attemptId !== event.attemptId) return state;
      return { ...state, pending: null, feedback: NONE, net: 'ok', error: event.error };

    case 'NET':
      if (event.net === 'down') return { ...state, net: 'down', reconnecting: false, pending: null, feedback: NONE };
      return { ...state, net: event.net };

    case 'RECONNECT':
      return state.net === 'down' ? { ...state, reconnecting: true } : state;

    case 'OFFLINE':
      return { ...state, offline: event.offline };

    case 'ANIM_END':
      return state.phase === 'reveal' && state.animating ? { ...state, animating: false } : state;

    case 'SKIP':
      if (state.phase !== 'reveal' || !state.animating) return state;
      return { ...state, animating: false, skipToken: state.skipToken + 1 };

    case 'SHOW_RESULTS':
      if (state.phase !== 'reveal' || state.run?.phase !== 'finished') return state;
      return { ...state, ...freshRound, phase: 'results', error: null };

    case 'SHOW_DAILY':
      if (state.phase !== 'results' || !state.daily) return state;
      return { ...state, run: state.daily, error: null, notice: null };

    case 'NEW_DAY':
      return { ...state, newDay: true };
  }
}

/** The one request to send at zero (PLAN.md 1.6). */
export function closingRequest(state: GameState): { kind: 'final'; text: string } | { kind: 'close' } {
  const text = state.input.trim();
  const locked = state.run?.current?.attemptsLeft === 0;
  return !isBlank(text) && !locked && !state.rejected.includes(text) ? { kind: 'final', text } : { kind: 'close' };
}

/* ---------- Selectors ---------- */

/** The phase whose screen should be drawn: while starting, the screen the player came from. */
export function screenOf(state: GameState): Exclude<Phase, 'starting'> {
  return state.phase === 'starting' ? (state.startingFrom ?? 'landing') : state.phase;
}

export function promptOf(state: GameState): PromptPublic | null {
  return state.run?.rounds[state.round]?.prompt ?? null;
}

/** Result of the round on screen. Set during its reveal. */
export function resultOf(state: GameState): RoundResult | null {
  return state.run?.rounds[state.round]?.result ?? null;
}

export function modeOf(state: GameState): RunMode {
  return state.run?.mode ?? 'daily';
}
