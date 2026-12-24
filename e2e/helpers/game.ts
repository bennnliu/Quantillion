import { expect, type Locator, type Page, type Request } from '@playwright/test';
import { promptAt, usd } from './content';
import type { GameServer } from './server';

const API_HEADERS = { 'x-quantillion': '1' };

export interface RunView {
  runId: string;
  sheetNo: number | null;
  phase: 'idle' | 'countdown' | 'answering' | 'finished';
  roundIndex: number;
  total: number;
  current: { index: number; startsAt: number; deadlineAt: number; attemptsLeft: number } | null;
  rounds: {
    status: string;
    prompt: { text: string } | null;
    result: { profit: number; answer: { display: string } | null } | null;
  }[];
}
export interface SessionView {
  serverNow: number;
  day: { sheetNo: number; dayId: string };
  daily: RunView | null;
  practice: RunView | null;
}

/** The game as a player meets it: found by role, label and copy, never by structure. */
export class Game {
  /** The six labels a player can act on. */
  readonly startButton: Locator;
  readonly submitButton: Locator;
  readonly nextButton: Locator;
  readonly resultsButton: Locator;
  readonly helpButton: Locator;
  /** The one text input. Only visible to assistive technology during a round. */
  readonly input: Locator;
  readonly prompt: Locator;
  /** The verdict of a round. */
  readonly verdict: Locator;
  /** The heading of the finished sheet. */
  readonly complete: Locator;

  constructor(readonly page: Page) {
    this.startButton = page.getByRole('button', { name: /break ground/i });
    this.submitButton = page.getByRole('button', { name: /submit answer/i });
    this.nextButton = page.getByRole('button', { name: 'Next prompt' });
    this.resultsButton = page.getByRole('button', { name: 'See results' });
    this.helpButton = page.getByRole('button', { name: 'How it works' }).first();
    this.input = page.getByRole('textbox', { name: /^Name / });
    this.prompt = page.getByRole('heading', { level: 1, name: /^Name (?!the answer)/ });
    this.verdict = page.getByRole('region', { name: 'Result', exact: true });
    this.complete = page.getByRole('heading', { level: 1, name: /complete$/i });
  }

  /* ---------- Moving through the game ---------- */

  async open(): Promise<void> {
    await this.page.goto('/');
  }

  async openLanding(): Promise<void> {
    await this.open();
    await expect(this.startButton).toBeVisible();
  }

  /** Landing to a running clock, by keyboard. */
  async begin(): Promise<void> {
    await this.openLanding();
    await expect(this.startButton).toBeFocused();
    await this.page.keyboard.press('Enter');
    await this.running(0);
  }

  /** Waits until the clock of this round runs and the box takes answers. */
  async running(round?: number): Promise<void> {
    if (round !== undefined) await expect(this.prompt).toHaveText(promptAt(round).text);
    await expect(this.input).toBeEditable();
    await expect(this.submitButton).toBeEnabled();
  }

  /** Types over what is in the box and presses Enter. */
  async say(text: string): Promise<void> {
    await expect(this.input).toBeFocused();
    await this.input.selectText();
    await this.page.keyboard.type(text);
    await this.page.keyboard.press('Enter');
  }

  async expectVerdict(tier: string, answer: string | null, profit: number): Promise<void> {
    await expect(this.verdict.getByRole('heading', { name: tier })).toBeVisible();
    if (answer !== null) await expect(this.page.getByText(answer, { exact: true }).first()).toBeVisible();
    await expect(this.verdict).toContainText(profit ? `+${usd(profit)}` : '$0');
  }

  /** Leaves the verdict by Enter: the first press may only finish the drawing. */
  async advance(): Promise<void> {
    await expect(this.verdict).toBeVisible();
    await expect(async () => {
      if (await this.verdict.isVisible()) await this.page.keyboard.press('Enter');
      await expect(this.verdict).toBeHidden({ timeout: 500 });
    }).toPass({ intervals: [100], timeout: 10_000 });
  }

  /** The status line, or any other live message, says this. */
  status(text: string | RegExp): Locator {
    return this.page.getByRole('status').filter({ hasText: text });
  }

  /* ---------- Time ----------
   * No test waits on a short real clock: a slow machine would lose the race. Rounds and countdowns are long, and the
   * test moves the server and the page forward together. Needs `page.clock.install()` before the page is opened.
   */

  /** Moves both clocks to a moment of the open round. The server ends up slightly ahead, so nothing arrives early. */
  private async skipTo(server: GameServer, moment: (current: NonNullable<RunView['current']>) => number) {
    const { serverNow, daily } = await this.session();
    const by = Math.max(0, Math.round(moment(daily!.current!) - serverNow));
    await server.setClock(serverNow + by + 500);
    await this.page.clock.fastForward(by);
  }

  /** Ends the countdown now. */
  async skipCountdown(server: GameServer): Promise<void> {
    await expect(this.page.getByText(/clock starts in/i)).toBeVisible();
    await this.skipTo(server, (current) => current.startsAt);
  }

  /** Leaves one second on the clock of the running round. */
  async runDownClock(server: GameServer): Promise<void> {
    await this.skipTo(server, (current) => current.deadlineAt - 1_000);
  }

  /** Waits until no movement is under way: entrance animations, fades and drawings. */
  async settled(): Promise<void> {
    await this.page.waitForFunction(() =>
      document
        .getAnimations()
        .every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity),
    );
  }

  /* ---------- The server, asked directly with the cookie of this browser ---------- */

  async session(): Promise<SessionView> {
    const res = await this.page.request.get('/api/session', { headers: API_HEADERS });
    expect(res.ok()).toBe(true);
    return res.json();
  }

  private async post<T>(path: string, data: object): Promise<T> {
    const res = await this.page.request.post(`/api${path}`, { headers: API_HEADERS, data });
    expect(res.ok(), `${path} ${res.status()}`).toBe(true);
    return res.json();
  }

  /**
   * Plays rounds without the browser. An answer per round; null lets the clock run out: the server closes no round
   * early, so its clock is moved to the deadline.
   * The server takes answers during the countdown, so this needs no waiting.
   */
  async seed(answers: readonly (string | null)[]): Promise<RunView> {
    await this.session();
    let run = await this.post<RunView>('/runs', { mode: 'daily' });
    for (const text of answers) {
      const round = `/runs/${run.runId}/rounds/${run.roundIndex}`;
      const opened = await this.post<RunView>(`${round}/start`, {});
      if (text === null) {
        await this.post('/__test/clock', { offsetMs: opened.current!.deadlineAt - Date.now() });
        run = await this.post(`${round}/close`, {});
      } else {
        const res = await this.post<{ status: string; run: RunView }>(`${round}/answer`, {
          text,
          attemptId: attemptId(),
        });
        expect(res.status, text).toBe('accepted');
        run = res.run;
      }
    }
    return run;
  }

  /** Uses up refused attempts in the open round. */
  async wasteAttempts(count: number): Promise<void> {
    const { daily } = await this.session();
    const url = `/runs/${daily!.runId}/rounds/${daily!.current!.index}/answer`;
    for (let i = 0; i < count; i++) await this.post(url, { text: `zzqx ${i}`, attemptId: attemptId() });
  }
}

let attempts = 0;
const attemptId = () => `e2e-attempt-${Date.now()}-${attempts++}`;

export const isAnswer = (r: Request) => r.method() === 'POST' && r.url().endsWith('/answer');
export const isStart = (r: Request) => r.method() === 'POST' && r.url().endsWith('/start');
export const isClose = (r: Request) => r.method() === 'POST' && r.url().endsWith('/close');

/** Records the API calls the page makes. */
export function recordRequests(page: Page): Request[] {
  const list: Request[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/')) list.push(r);
  });
  return list;
}

/** Everything that must be on screen is, without scrolling. */
export async function expectOnScreen(page: Page, ...locators: Locator[]): Promise<void> {
  for (const locator of locators) await expect(locator).toBeInViewport({ ratio: 0.99 });
  const scroll = await page.evaluate(() => {
    const el = document.documentElement;
    return { x: el.scrollWidth - el.clientWidth, y: Math.round(window.scrollY) };
  });
  expect(scroll, 'no sideways overflow, not scrolled').toEqual({ x: 0, y: 0 });
}
