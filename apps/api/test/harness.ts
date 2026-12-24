/** Runs the real app in process, with an injected clock, ids and store, and plays it the way the browser does. */
import { createContentRepo } from '@quantillion/content';
import { matchAnswer } from '@quantillion/engine';
import {
  type AnswerRequest,
  type AnswerResponse,
  type ApiErrorBody,
  CSRF_HEADER,
  type ContentBundle,
  dayIdFor,
  type PromptData,
  type RunMode,
  type RunSnapshot,
  type SessionResponse,
  type SheetResponse,
  sheetNoFor,
} from '@quantillion/shared';
import { expect } from 'vitest';
import { type AppDeps, createApp, DEFAULT_RUN_CONFIG, randomId } from '../src/app';
import { MemoryStore } from '../src/store/memory';
import type { Store } from '../src/store/types';

export const SECRET = 'test-secret-that-is-long-enough-0123456789';
/** Noon in New York on the day of Sheet No. 1. */
export const NOON = Date.UTC(2026, 11, 24, 17);
export const DAY_MS = 86_400_000;
export const { roundMs: ROUND_MS, countdownMs: COUNTDOWN_MS, graceMs: GRACE_MS } = DEFAULT_RUN_CONFIG;
/** Matches nothing in any prompt. */
export const NONSENSE = 'zzqxv wkkj';

export interface Reply<T = unknown> {
  status: number;
  body: T;
  headers: Headers;
}

export interface World {
  app: ReturnType<typeof createApp>;
  store: Store;
  clock: { now: number };
  content: ReturnType<typeof createContentRepo>;
  log: Record<string, unknown>[];
  guest(): Client;
}

export function createWorld(
  bundle: ContentBundle,
  options: { store?: Store; config?: Partial<AppDeps['config']>; content?: Partial<World['content']> } = {},
): World {
  const clock = { now: NOON };
  const log: Record<string, unknown>[] = [];
  const store = options.store ?? new MemoryStore({ log: (e) => log.push(e) });
  const content = { ...createContentRepo(bundle), ...options.content };
  const app = createApp({
    store,
    content,
    now: () => clock.now,
    random: Math.random,
    newId: randomId,
    config: {
      ...DEFAULT_RUN_CONFIG,
      cookieSecret: SECRET,
      originVerify: null,
      secureCookie: true,
      standalone: false,
      version: 'test',
      ...options.config,
    },
    log: (e) => log.push(e),
  });
  return { app, store, clock, content, log, guest: () => new Client(app) };
}

let attempts = 0;
export const attemptId = () => `attempt-${++attempts}`;

export class Client {
  cookie = '';
  /** Called with every reply. */
  onReply: (reply: Reply, path: string) => void = () => {};

  constructor(private readonly app: World['app']) {}

  async send<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply<T>> {
    const res = await this.app.request(`/api${path}`, {
      method,
      headers: {
        [CSRF_HEADER]: '1',
        ...(body !== undefined && { 'content-type': 'application/json' }),
        ...(this.cookie && { cookie: this.cookie }),
        ...headers,
      },
      ...(body !== undefined && { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) this.cookie = setCookie.split(';')[0]!;
    expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    const reply = { status: res.status, body: (await res.json()) as T, headers: res.headers };
    expect(reply.body).toHaveProperty('serverNow', expect.any(Number));
    this.onReply(reply, path);
    return reply;
  }

  session = async () => (await this.send<SessionResponse>('GET', '/session')).body;
  create = (mode: RunMode) => this.send<RunSnapshot & ApiErrorBody>('POST', '/runs', { mode });
  run = (runId: string) => this.send<RunSnapshot>('GET', `/runs/${runId}`);
  start = (runId: string, n: number) =>
    this.send<RunSnapshot & ApiErrorBody>('POST', `/runs/${runId}/rounds/${n}/start`, {});
  close = (runId: string, n: number) =>
    this.send<RunSnapshot & ApiErrorBody>('POST', `/runs/${runId}/rounds/${n}/close`, {});
  sheet = (runId: string, n: number) =>
    this.send<SheetResponse & ApiErrorBody>('GET', `/runs/${runId}/rounds/${n}/sheet`);
  answer = (runId: string, n: number, text: string, extra: Partial<AnswerRequest> = {}) =>
    this.send<AnswerResponse & ApiErrorBody>('POST', `/runs/${runId}/rounds/${n}/answer`, {
      text,
      attemptId: attemptId(),
      ...extra,
    });
}

/** A new guest with today's run. */
export async function newPlayer(world: World): Promise<{ guest: Client; runId: string }> {
  const guest = world.guest();
  await guest.session();
  const { body } = await guest.create('daily');
  return { guest, runId: body.runId };
}

/** Prompts of today's daily sheet, by round. */
export function todaysPrompts(world: World): PromptData[] {
  return world.content.dailyPromptIds(sheetNoFor(dayIdFor(world.clock.now))).map((id) => world.content.prompt(id)!);
}

/** Starts round n and moves the clock to the moment it runs. */
export async function openRound(world: World, guest: Client, runId: string, n: number): Promise<RunSnapshot> {
  const { status, body } = await guest.start(runId, n);
  expect(status).toBe(200);
  world.clock.now += COUNTDOWN_MS;
  return body;
}

/** Lets the clock of the open round n run out and closes it, as the browser does at zero. */
export async function timeOut(world: World, guest: Client, runId: string, n: number) {
  world.clock.now = (await guest.run(runId)).body.current!.deadlineAt;
  const reply = await guest.close(runId, n);
  expect(reply.status).toBe(200);
  return reply;
}

/** Plays rounds [from, to). `pick` returns the text to answer with, or null to let the round close. */
export async function playRounds(
  world: World,
  guest: Client,
  runId: string,
  from: number,
  to: number,
  pick: (prompt: PromptData, n: number) => string | null = (prompt) => prompt.answers[0]!.display,
): Promise<RunSnapshot> {
  let last: RunSnapshot | undefined;
  for (let n = from; n < to; n++) {
    const opened = await openRound(world, guest, runId, n);
    world.clock.now += 5_000;
    const text = pick(world.content.prompt(opened.rounds[n]!.prompt!.id)!, n);
    if (text === null) {
      last = (await timeOut(world, guest, runId, n)).body;
    } else {
      const { body } = await guest.answer(runId, n, text);
      expect(body.status, text).toBe('accepted');
      last = (body as { run: RunSnapshot }).run;
    }
  }
  return last!;
}

/** A misspelling of one of the prompt's answers that gives the wanted verdict, or null if there is none. */
export function typoFor(world: World, prompt: PromptData, kind: 'suggest' | 'close'): string | null {
  const index = world.content.index(prompt.id)!;
  for (const answer of prompt.answers) {
    if (kind === 'close' && answer.tier !== 'jackpot') continue;
    for (const name of [answer.display, ...answer.aliases]) {
      for (const at of [name.length - 2, 2]) {
        if (at < 1) continue;
        const typo = `${name.slice(0, at)}q${name.slice(at)}`;
        if (matchAnswer(index, typo, { allowFuzzy: true }).kind === kind) return typo;
      }
    }
  }
  return null;
}

/** Moves the clock to a day whose sheet has a fitting prompt. Returns its round. */
export function goToSheetWith(world: World, fits: (prompt: PromptData) => boolean): number {
  for (let day = 0; day < 60; day++) {
    const round = todaysPrompts(world).findIndex(fits);
    if (round >= 0) return round;
    world.clock.now += DAY_MS;
  }
  throw new Error('No sheet has a fitting prompt.');
}
