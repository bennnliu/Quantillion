import type { AnswerRequest, AnswerResponse, RunMode, RunSnapshot, SheetResponse } from '@quantillion/shared';
import { ApiClient, ApiError } from '../api/client';
import { createHttpTransport, type Transport } from '../api/transport';
import { isBlank } from './blank';
import { closingRequest, type GameEvent, type GameState, initialState, reduce } from './machine';

export const SLOW_AFTER_MS = 400;
export const REVEAL_GUARD_MS = 400;
export const RETRY_DELAYS_MS = [500, 1_000, 2_000] as const;
const TICK_MS = 250;
/** Refused at zero with no more than this left: the round waits in "closing" instead of coming back to life. */
const LAST_MOMENT_MS = 1_000;
/** The closing request leaves this much after zero, plus what the clock estimate may be off. Well inside GRACE_MS. */
export const CLOSE_MARGIN_MS = 60;
const MAX_CLOSE_MARGIN_MS = 500;
const SYNC_PAUSE_MS = 1_000;
const RESET_TICK_MS = 30_000;

export interface GameOptions {
  /** Default: fetch on /api. */
  transport?: Transport;
  /** Replaces the device clocks. The lab passes one that can stand still. */
  now?: () => number;
  /** The API runs inside this page: being offline changes nothing. */
  standalone?: boolean;
  /** Lab only: requests that never answer do not time out, so "Checking…" and friends hold still. */
  holdRequests?: boolean;
  /** Runs once after connect(): the lab uses it to drive the game into a state. */
  script?: (controller: GameController) => void | Promise<void>;
}

export interface GameActions {
  /** Landing: opens today's sheet. Call it straight from the click or key handler (iOS keyboard). */
  start(): void;
  /**
   * Reveal: the first call finishes the animation, the next one opens the next prompt or the results.
   * Ignored for the first 400 ms and for key repeats: pass `event.repeat`.
   */
  advance(repeat?: boolean): void;
  /** Results: opens a new practice sheet. */
  practice(): void;
  /** Practice results: back to today's result. */
  showDaily(): void;
  /** Loads today's sheet again, for example after midnight (`game.newDay`). */
  reload(): void;
  /** RETRY on the first-load failure and on the "Connection lost" banner. */
  retry(): void;
  setInput(text: string): void;
  /** Enter: submits the box, confirms the suggestion that is showing, or presses RETRY on the banner. */
  submit(): void;
  /** Ambiguous chip: submits that option. */
  submitOption(option: string): void;
  /** Esc: dismisses the suggestion. */
  dismiss(): void;
  /** Call when the reveal animation ends by itself (Skyline onRevealDone, TowerHero onDone). */
  revealDone(): void;
  /** Answers of one prompt of the finished run on screen. Cached. Rejects with ApiError. */
  loadSheet(round: number): Promise<SheetResponse>;
  /** Estimated server time, epoch ms. */
  serverNow(): number;
  /**
   * Ref callback for the text input. The game then focuses it and selects refused text by itself.
   * Lock the input with readOnly, not disabled: a disabled input cannot take focus.
   */
  attachInput(el: HTMLInputElement | null): void;
}

/** Performs the effects of the state machine: requests, retries, timers and input focus. */
export class GameController implements GameActions {
  private state: GameState = initialState;
  private readonly listeners = new Set<() => void>();
  private readonly api: ApiClient;
  private readonly script: GameOptions['script'];
  private readonly standalone: boolean;
  private running = false;
  private scripted = false;
  /** Goes up when the state is redrawn from the server: replies to older requests are dropped. */
  private epoch = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private slowTimer: ReturnType<typeof setTimeout> | undefined;
  /** Ends the current retry pause early. */
  private wake: (() => void) | null = null;
  /** Enter was pressed on new text while an answer was being checked. */
  private queued = false;
  private revealedAt = 0;
  private inputEl: HTMLInputElement | null = null;
  /** What had the focus when a start request took it for the phone keyboard. */
  private opener: Element | null = null;
  /** The day the player was on when the server turned out not to have their run. */
  private movedFrom: string | null = null;
  private syncedAt = Number.NEGATIVE_INFINITY;
  /** Practice run created but not opened yet, so a failed start does not create another. */
  private unopened: RunSnapshot | null = null;
  private readonly sheets = new Map<string, Promise<SheetResponse>>();

  constructor(options: GameOptions = {}) {
    this.api = new ApiClient(options.transport ?? createHttpTransport(), options.now, options.holdRequests);
    this.script = options.script;
    this.standalone = options.standalone ?? false;
    // Actions are passed around as plain functions.
    this.start = this.start.bind(this);
    this.advance = this.advance.bind(this);
    this.practice = this.practice.bind(this);
    this.showDaily = this.showDaily.bind(this);
    this.reload = this.reload.bind(this);
    this.retry = this.retry.bind(this);
    this.setInput = this.setInput.bind(this);
    this.submit = this.submit.bind(this);
    this.submitOption = this.submitOption.bind(this);
    this.dismiss = this.dismiss.bind(this);
    this.revealDone = this.revealDone.bind(this);
    this.loadSheet = this.loadSheet.bind(this);
    this.serverNow = this.serverNow.bind(this);
    this.attachInput = this.attachInput.bind(this);
  }

  /* ---------- Store ---------- */

  readonly getState = (): GameState => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Loads the session and starts the timers. Safe to call again after disconnect() (React StrictMode). */
  connect(): void {
    if (this.running) return;
    this.running = true;
    document.addEventListener('visibilitychange', this.tick);
    if (!this.standalone) {
      window.addEventListener('online', this.onOnline);
      window.addEventListener('offline', this.onOffline);
      this.dispatch({ type: 'OFFLINE', offline: navigator.onLine === false });
    }
    void this.boot();
    if (this.script && !this.scripted) {
      this.scripted = true;
      void this.script(this);
    }
  }

  disconnect(): void {
    this.running = false;
    this.epoch++;
    clearTimeout(this.timer);
    clearTimeout(this.slowTimer);
    this.wake?.();
    window.removeEventListener('online', this.onOnline);
    window.removeEventListener('offline', this.onOffline);
    document.removeEventListener('visibilitychange', this.tick);
  }

  private dispatch(event: GameEvent): void {
    const prev = this.state;
    this.state = reduce(prev, event);
    if (this.state === prev) return;
    if (this.state.phase === 'reveal' && prev.phase !== 'reveal') this.revealedAt = performance.now();
    this.schedule();
    for (const listener of [...this.listeners]) listener();
  }

  /* ---------- Clock ---------- */

  serverNow(): number {
    return this.api.clock.now();
  }

  /** The next moment at which the clock changes the state by itself. */
  private boundary(): number | null {
    const { phase, run, day, newDay } = this.state;
    if (phase === 'countdown') return run?.current?.startsAt ?? null;
    if (phase === 'answering') return run?.current?.deadlineAt ?? null;
    if ((phase === 'landing' || phase === 'results') && !newDay) return day?.resetsAt ?? null;
    return null;
  }

  private schedule(): void {
    clearTimeout(this.timer);
    if (!this.running) return;
    const at = this.boundary();
    if (at === null) return;
    const playing = this.state.phase === 'countdown' || this.state.phase === 'answering';
    // Short steps: the clock estimate can move and timers sleep in background tabs.
    const delay = Math.min(Math.max(1, Math.ceil(at - this.serverNow())), playing ? TICK_MS : RESET_TICK_MS);
    this.timer = setTimeout(this.tick, delay);
  }

  private readonly tick = (): void => {
    if (!this.running) return;
    if (this.api.clock.check()) void this.syncClock();
    const at = this.boundary();
    if (at === null) return;
    if (this.serverNow() < at) {
      this.schedule();
      return;
    }
    switch (this.state.phase) {
      case 'countdown':
        this.dispatch({ type: 'CLOCK_OPEN' });
        this.tick();
        break;
      case 'answering': {
        const inFlight = this.state.pending !== null;
        this.dispatch({ type: 'CLOCK_ZERO' });
        // An answer already on its way decides the round if it can. Otherwise its reply triggers settle().
        if (inFlight) this.wake?.();
        else void this.settle();
        break;
      }
      case 'landing':
        this.dispatch({ type: 'NEW_DAY' });
        void this.refreshLanding();
        break;
      default:
        this.dispatch({ type: 'NEW_DAY' });
    }
  };

  /** The device slept or its time was changed: ask the server what time it is. */
  private async syncClock(): Promise<void> {
    if (performance.now() - this.syncedAt < SYNC_PAUSE_MS) return;
    this.syncedAt = performance.now();
    try {
      await this.api.syncClock();
      this.tick();
    } catch {
      // The next tick or the next reply sets it right, and the server judges by its own clock anyway.
    }
  }

  /* ---------- Loading ---------- */

  private async boot(): Promise<void> {
    const epoch = ++this.epoch;
    this.wake?.();
    this.dispatch({ type: 'BOOT' });
    try {
      const session = await this.api.session();
      if (epoch !== this.epoch) return;
      this.unopened = null;
      const from = this.movedFrom;
      this.movedFrom = null;
      const notice = from === null ? null : session.day.dayId === from ? 'lost' : 'newDay';
      this.dispatch({ type: 'SESSION_OK', session, notice });
      if (this.state.phase === 'answering' || this.state.phase === 'countdown') this.focusInput();
      // Out of a round that is gone: on this screen the input is hidden, and Enter there would do nothing.
      else if (this.state.phase !== 'starting' && document.activeElement === this.inputEl) this.inputEl?.blur();
      if (this.state.phase === 'starting' && session.practice) {
        this.unopened = session.practice;
        await this.open('practice', epoch);
      }
    } catch {
      if (epoch === this.epoch) this.dispatch({ type: 'SESSION_FAIL' });
    }
  }

  /** The server does not have the run on screen, or its day is over: load what there is and say why. */
  private relocate(): void {
    this.movedFrom = this.state.day?.dayId ?? null;
    void this.boot();
  }

  /** Midnight passed on the landing page: show the new sheet number without a loading screen. */
  private async refreshLanding(): Promise<void> {
    const epoch = this.epoch;
    try {
      const session = await this.api.session();
      if (epoch === this.epoch && this.state.phase === 'landing') this.dispatch({ type: 'SESSION_OK', session });
    } catch {
      // Start still works: the server decides which day it is.
    }
  }

  /** Redraws from a server snapshot. */
  private adopt(run: RunSnapshot): void {
    this.epoch++;
    this.queued = false;
    clearTimeout(this.slowTimer);
    this.wake?.();
    this.dispatch({ type: 'SNAPSHOT', run });
    if (this.state.phase === 'answering' || this.state.phase === 'countdown') this.focusInput();
  }

  reload(): void {
    this.movedFrom = null;
    void this.boot();
  }

  retry(): void {
    if (this.state.phase === 'fatal') void this.boot();
    else if (this.state.net === 'down') void this.resync();
  }

  private async resync(): Promise<void> {
    const runId = this.state.run?.runId;
    if (!runId) return this.boot();
    const epoch = ++this.epoch;
    this.dispatch({ type: 'RECONNECT' });
    try {
      const run = await this.api.getRun(runId);
      if (epoch === this.epoch) this.adopt(run);
    } catch (err) {
      if (epoch !== this.epoch) return;
      if (err instanceof ApiError && err.code === 'NOT_FOUND') return this.relocate();
      this.dispatch({ type: 'NET', net: 'down' });
    }
  }

  private readonly onOnline = (): void => {
    this.dispatch({ type: 'OFFLINE', offline: false });
    this.tick();
    this.wake?.();
    this.retry();
  };

  private readonly onOffline = (): void => {
    this.dispatch({ type: 'OFFLINE', offline: true });
  };

  /* ---------- Opening rounds ---------- */

  start(): void {
    if (this.state.phase === 'landing') this.play('daily');
  }

  practice(): void {
    if (this.state.phase === 'results') this.play('practice');
  }

  private play(mode: RunMode): void {
    // Before any await, or iOS keeps the keyboard closed.
    this.opener = document.activeElement;
    this.focusInput();
    this.dispatch({ type: 'START' });
    void this.open(mode, ++this.epoch);
  }

  private async open(mode: RunMode, epoch: number): Promise<void> {
    try {
      const run = (mode === 'practice' && this.unopened) || (await this.api.createRun(mode));
      if (epoch !== this.epoch) return;
      if (mode === 'practice') this.unopened = run;
      // Another tab may have played on: then follow the server.
      const untouched = run.phase === 'idle' && run.rounds.every((r) => r.status === 'pending');
      const opened = untouched ? await this.api.startRound(run.runId, 0) : run;
      if (epoch !== this.epoch) return;
      this.unopened = null;
      this.adopt(opened);
    } catch (err) {
      if (epoch === this.epoch) this.startFailed(err);
    }
  }

  private async openNext(run: RunSnapshot): Promise<void> {
    const epoch = ++this.epoch;
    try {
      const opened = await this.api.startRound(run.runId, run.roundIndex);
      if (epoch === this.epoch) this.adopt(opened);
    } catch (err) {
      if (epoch === this.epoch) this.startFailed(err);
    }
  }

  private startFailed(err: unknown): void {
    if (err instanceof ApiError) {
      if (err.run) {
        this.unopened = null;
        this.adopt(err.run);
        return;
      }
      // The server does not know this run or its day has moved on: load the session again.
      if (err.code === 'NOT_FOUND' || err.code === 'DAILY_NOT_FINISHED') {
        this.relocate();
        return;
      }
    }
    const rate = err instanceof ApiError && err.code === 'RATE_LIMITED';
    this.dispatch({ type: 'START_FAIL', error: rate ? 'rate' : 'start' });
    // The input is hidden on this screen: Enter there would do nothing.
    if (document.activeElement !== this.inputEl) return;
    this.inputEl?.blur();
    if (this.opener instanceof HTMLElement && this.opener !== this.inputEl) this.opener.focus({ preventScroll: true });
  }

  advance(repeat = false): void {
    const { phase, animating, run } = this.state;
    if (phase !== 'reveal' || !run || repeat) return;
    if (performance.now() - this.revealedAt < REVEAL_GUARD_MS) return;
    if (animating) {
      this.dispatch({ type: 'SKIP' });
    } else if (run.phase === 'finished') {
      this.dispatch({ type: 'SHOW_RESULTS' });
    } else {
      this.focusInput();
      this.dispatch({ type: 'START' });
      void this.openNext(run);
    }
  }

  revealDone(): void {
    this.dispatch({ type: 'ANIM_END' });
  }

  showDaily(): void {
    this.dispatch({ type: 'SHOW_DAILY' });
  }

  loadSheet(round: number): Promise<SheetResponse> {
    const runId = this.state.run?.runId;
    if (!runId) return Promise.reject(new ApiError('RUN_NOT_FINISHED', 'No run on screen'));
    const key = `${runId}/${round}`;
    let sheet = this.sheets.get(key);
    if (!sheet) {
      sheet = this.api.sheet(runId, round);
      this.sheets.set(key, sheet);
      sheet.catch((err: unknown) => {
        this.sheets.delete(key);
        const lost = err instanceof ApiError && err.code === 'NOT_FOUND';
        if (lost && this.state.phase === 'results' && this.state.run?.runId === runId) this.relocate();
      });
    }
    return sheet;
  }

  /* ---------- Answering ---------- */

  setInput(text: string): void {
    this.dispatch({ type: 'INPUT', text });
  }

  dismiss(): void {
    this.dispatch({ type: 'DISMISS' });
    this.focusInput();
  }

  submitOption(option: string): void {
    if (this.state.phase !== 'answering') return;
    this.setInput(option);
    this.submit();
    this.focusInput();
  }

  submit(): void {
    const { phase, feedback, input, pending, net, reconnecting } = this.state;
    if (net === 'down') {
      if (!reconnecting) this.retry();
      return;
    }
    if (phase !== 'answering' || feedback.kind === 'locked') return;
    if (feedback.kind === 'suggest') {
      // The server keeps the suggestion over a reload, but not what was typed.
      const { id, display } = feedback.suggestion;
      void this.send({ text: '', suggestionId: id }, feedback.text || display);
      return;
    }
    const text = input.trim();
    if (isBlank(text)) this.dispatch({ type: 'NUDGE' });
    else if (pending) this.queued = text !== pending.text;
    else void this.send({ text }, text);
  }

  /** Clock at zero and nothing in flight: send the box once, or close the round. */
  private async settle(): Promise<void> {
    const { run, round } = this.state;
    if (!run) return;
    const epoch = this.epoch;
    // A request that reached the server before its own zero would be refused.
    const margin = Math.min(MAX_CLOSE_MARGIN_MS, CLOSE_MARGIN_MS + this.api.clock.error);
    const wait = (run.current?.deadlineAt ?? 0) + margin - this.serverNow();
    if (wait > 0) {
      await this.pause(wait);
      if (epoch !== this.epoch || this.state.phase !== 'closing') return;
    }
    const request = closingRequest(this.state);
    if (request.kind === 'final') return this.send({ text: request.text, final: true }, request.text);
    try {
      const closed = await this.withRetry(epoch, () => this.api.closeRound(run.runId, round));
      if (epoch === this.epoch) this.adopt(closed);
    } catch (err) {
      if (epoch === this.epoch) this.answerFailed(err, null);
    }
  }

  private async send(req: Omit<AnswerRequest, 'attemptId'>, shown: string): Promise<void> {
    const { run, round } = this.state;
    if (!run) return;
    const epoch = this.epoch;
    const attemptId = newAttemptId();
    this.queued = false;
    this.dispatch({ type: 'SEND', attemptId, text: shown });
    clearTimeout(this.slowTimer);
    this.slowTimer = setTimeout(() => this.dispatch({ type: 'SLOW', attemptId }), SLOW_AFTER_MS);
    let response: AnswerResponse;
    try {
      response = await this.withRetry(epoch, () => this.api.answer(run.runId, round, { ...req, attemptId }));
    } catch (err) {
      if (epoch === this.epoch) this.answerFailed(err, attemptId);
      return;
    } finally {
      if (epoch === this.epoch) clearTimeout(this.slowTimer);
    }
    if (epoch !== this.epoch) return;
    this.dispatch({ type: 'RESPONSE', attemptId, response });
    if (this.state.phase === 'closing') {
      void this.settle();
    } else if (this.state.phase === 'answering') {
      if (this.queued) {
        this.queued = false;
        this.submit();
      } else {
        this.focusAfterReply();
      }
    }
  }

  /**
   * Repeats a request until it gets an answer. While the clock runs there is no limit; after zero a request that
   * was already failing gets one more try and a fresh one gets the three pauses, then the banner takes over.
   */
  private async withRetry<T>(epoch: number, request: () => Promise<T>): Promise<T> {
    const afterZero = () => this.state.phase === 'closing';
    const fresh = afterZero();
    let triesAfterZero = fresh ? RETRY_DELAYS_MS.length : 1;
    for (let i = 0; ; i++) {
      try {
        return await request();
      } catch (err) {
        if (epoch !== this.epoch || !(err instanceof ApiError)) throw err;
        const again = err.transient || (err.code === 'RATE_LIMITED' && afterZero());
        if (!again || (afterZero() && triesAfterZero-- <= 0)) throw err;
        this.dispatch({ type: 'NET', net: 'retrying' });
        // The last try of an old request has to land inside the server's grace period: no long pause.
        const step = afterZero() && !fresh ? 0 : Math.min(i, RETRY_DELAYS_MS.length - 1);
        await this.pause(RETRY_DELAYS_MS[step]!);
        if (epoch !== this.epoch) throw err;
      }
    }
  }

  private pause(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.wake = null;
        resolve();
      };
      const timer = setTimeout(done, ms);
      this.wake = done;
    });
  }

  /**
   * The round was closed here before its time on the server, which refused. The server is right: forget the old
   * estimate, and settle again when the last moments have passed. False if more is left: then the round goes on.
   */
  private waitForServer(run: RunSnapshot): boolean {
    const { phase, round } = this.state;
    if (phase !== 'closing' || run.current?.index !== round) return false;
    this.api.clock.trustLatest();
    const left = run.current.deadlineAt - run.serverNow;
    if (left > LAST_MOMENT_MS) return false;
    const epoch = this.epoch;
    void this.pause(Math.max(0, left)).then(() => {
      if (epoch === this.epoch && this.state.phase === 'closing') void this.settle();
    });
    return true;
  }

  private answerFailed(err: unknown, attemptId: string | null): void {
    if (err instanceof ApiError) {
      if (err.run) {
        if (!this.waitForServer(err.run)) this.adopt(err.run);
        return;
      }
      if (err.code === 'NOT_FOUND' || err.code === 'NO_SESSION') {
        this.relocate();
        return;
      }
      // Text the server cannot read is not on the sheet either.
      if (err.code === 'BAD_REQUEST' && attemptId) {
        const attemptsLeft = this.state.run?.current?.attemptsLeft ?? 1;
        const response: AnswerResponse = { status: 'unknown', attemptsLeft, serverNow: this.serverNow() };
        this.dispatch({ type: 'RESPONSE', attemptId, response });
        if (this.state.phase === 'closing') void this.settle();
        else this.focusAfterReply();
        return;
      }
    }
    if (this.state.phase === 'answering' && attemptId) {
      const rate = err instanceof ApiError && err.code === 'RATE_LIMITED';
      this.dispatch({ type: 'SEND_FAIL', attemptId, error: rate ? 'rate' : null });
      this.focusInput();
    } else {
      this.dispatch({ type: 'NET', net: 'down' });
    }
  }

  /* ---------- Focus ---------- */

  attachInput(el: HTMLInputElement | null): void {
    this.inputEl = el;
  }

  private focusInput(): void {
    this.inputEl?.focus({ preventScroll: true });
  }

  /** Keeps the refused text: selected, so typing replaces it, or with the caret at its end to fix a typo. */
  private focusAfterReply(): void {
    const { feedback, input } = this.state;
    const el = this.inputEl;
    if (!el) return;
    this.focusInput();
    // The player has typed on since: leave the caret alone.
    if (!('text' in feedback) || feedback.text !== input.trim()) return;
    if (feedback.kind === 'unknown' || feedback.kind === 'ambiguous') el.select();
    else el.setSelectionRange(el.value.length, el.value.length);
  }
}

/** crypto.randomUUID is missing on plain-http pages, for example a phone testing against a dev machine. */
function newAttemptId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}
