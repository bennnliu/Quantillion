import { test as base, expect } from '@playwright/test';
import { Game } from './game';
import { Problems } from './problems';
import { BASE_PORT, type GameServer, PINNED_NOW, type ServerOptions, startTestServer } from './server';

export { expect };

/** Full-length rounds with a short countdown: quick to reach, never a race against the clock. */
export const QUICK: ServerOptions = { roundMs: 25_000, countdownMs: 300, fixtures: true };
/** A countdown that lasts until the test ends it with `game.skipCountdown`. */
export const HELD: ServerOptions = { ...QUICK, countdownMs: 60_000 };
/** What players get. */
export const REAL_TIME: ServerOptions = { roundMs: 25_000, countdownMs: 3_000, fixtures: true };
/** The real question bank. */
export const REAL_CONTENT: ServerOptions = { ...QUICK, fixtures: false };

export interface WorkerOptions {
  serverOptions: ServerOptions;
}

interface TestFixtures {
  game: Game;
  /** Fails the test on console errors, warnings and failed requests it did not announce. */
  problems: Problems;
  pinnedClock: undefined;
}

/**
 * One server per worker. A new browser context is a new guest, so tests on one server do not see each other.
 * Files choose a server with `test.use({ serverOptions: HELD })` at the top level.
 */
export const test = base.extend<TestFixtures, WorkerOptions & { server: GameServer }>({
  serverOptions: [QUICK, { scope: 'worker', option: true }],
  server: [
    async ({ serverOptions }, use, worker) => {
      const server = await startTestServer(BASE_PORT + worker.parallelIndex, serverOptions);
      await use(server);
      await server.stop();
    },
    { scope: 'worker', timeout: 60_000 },
  ],
  baseURL: async ({ server }, use) => use(server.url),
  // Quick by default. Tests about motion ask for it.
  contextOptions: { reducedMotion: 'reduce' },
  pinnedClock: [
    async ({ server }, use) => {
      await server.setClock(PINNED_NOW);
      await use(undefined);
    },
    { auto: true },
  ],
  problems: [
    async ({ context }, use) => {
      const problems = new Problems(context);
      await use(problems);
      expect(problems.unexpected(), 'console messages and failed requests').toEqual([]);
    },
    { auto: true },
  ],
  game: async ({ page, problems: _watching }, use) => use(new Game(page)),
});
