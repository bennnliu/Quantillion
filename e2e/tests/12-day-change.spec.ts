import { dayIdFor, dayLabel, nextResetAt } from '../../packages/shared/src/time';
import { BASE_PORT, PINNED_NOW, PINNED_SHEET, spawnServer } from '../helpers/server';
import { expect, test } from '../helpers/test';

/** Midnight in New York at the end of the pinned day. */
const MIDNIGHT = nextResetAt(PINNED_NOW);
const DAY = 86_400_000;
const sheet = (n: number) => new RegExp(`Sheet No\\. ${n}\\b`, 'i');

test('12a. the next day brings the next sheet', async ({ page, game, server }) => {
  await game.openLanding();
  await expect(page.getByText(sheet(PINNED_SHEET)).first()).toBeVisible();
  await server.setClock(MIDNIGHT + DAY / 2);
  await page.reload();
  await expect(page.getByText(sheet(PINNED_SHEET + 1)).first()).toBeVisible();
  // Whatever the launch day is: the pinned day is a fixed number of days after it.
  const label = dayLabel(dayIdFor(MIDNIGHT + DAY / 2));
  await expect(page.getByText(new RegExp(label, 'i')).first()).toBeVisible();
});

test('12b. an open landing page changes by itself at midnight', async ({ page, game, server }) => {
  await page.clock.install();
  await server.setClock(MIDNIGHT - 40_000);
  await game.openLanding();
  await expect(page.getByText(/New sheet in 00:00:[0-3]\d \(midnight, New York\)/)).toBeVisible();
  // Past midnight on both clocks.
  await server.setClock(MIDNIGHT + 1_000);
  await page.clock.fastForward(41_000);
  await expect(page.getByText(sheet(PINNED_SHEET + 1)).first()).toBeVisible();
  await expect(page.getByText(/New sheet in (24:00:00|23:5\d:\d\d)/)).toBeVisible();
  await game.startButton.click();
  await game.running(0);
  expect((await game.session()).daily!.sheetNo).toBe(PINNED_SHEET + 1);
});

test('12c. a run in progress at midnight can be finished', async ({ page, game, server }) => {
  await game.seed(['Red', 'Python', 'HSBC', 'Alpha', 'Oxygen']);
  await server.setClock(MIDNIGHT - 600_000);
  await game.open();
  await expect(game.nextButton).toBeVisible();
  // Round 6 starts before midnight by the server's clock, and midnight passes while it is open.
  await server.setClock(MIDNIGHT - 10_000);
  await game.advance();
  await game.running(5);
  await server.setClock(MIDNIGHT + 1_000);
  expect((await game.session()).day.sheetNo).toBe(PINNED_SHEET + 1);
  await game.say('Mango');
  await game.expectVerdict('Off-Index', 'Mango', 300);
  await game.advance();
  await game.running(6);
  await game.say('Seine');
  await game.expectVerdict('Off-Index', 'Seine', 300);
  await game.advance();
  await expect(game.complete).toHaveText(sheet(PINNED_SHEET));
  await expect(page.getByText('out of $7,000')).toBeVisible();
  // The new sheet is offered, or a reload brings it.
  await page.reload();
  await expect(game.startButton).toBeVisible();
  await expect(page.getByText(sheet(PINNED_SHEET + 1)).first()).toBeVisible();
});

test('12d. production has no test hooks', async () => {
  const port = BASE_PORT + 20 + test.info().parallelIndex;
  const env = { NODE_ENV: 'production', Q_COOKIE_SECRET: 'e2e-only-secret-that-is-long-enough-0123456789' };
  const off = { Q_TEST_HOOKS: '', Q_FIXTURES: '', Q_ROUND_MS: '', Q_COUNTDOWN_MS: '', Q_GRACE_MS: '' };
  const server = await spawnServer(port, { ...off, ...env });
  try {
    for (const hook of ['clock', 'reset']) {
      const res = await fetch(`${server.url}/api/__test/${hook}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-quantillion': '1' },
        body: '{"offsetMs":0}',
      });
      expect(res.status, hook).toBe(404);
    }
    const page = await fetch(server.url);
    expect(page.status).toBe(200);
    expect(page.headers.get('content-security-policy')).toContain("script-src 'self'");
    const session = await fetch(`${server.url}/api/session`, { headers: { 'x-quantillion': '1' } });
    expect(session.headers.get('set-cookie')).toMatch(/HttpOnly.*Secure|Secure.*HttpOnly/i);
    expect((await session.json()).config).toMatchObject({ roundMs: 25_000, countdownMs: 3_000 });
  } finally {
    await server.stop();
  }
  await expect(spawnServer(port, { ...off, ...env, Q_TEST_HOOKS: '1' })).rejects.toThrow(/production/);
});
