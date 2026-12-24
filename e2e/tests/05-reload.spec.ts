import { expect, HELD, test } from '../helpers/test';

test.use({ serverOptions: HELD });
test.beforeEach(async ({ page }) => page.clock.install());

test('5a. reload during the countdown keeps the start time', async ({ page, game, server }) => {
  await game.openLanding();
  await page.keyboard.press('Enter');
  await expect(page.getByText(/clock starts in/i)).toBeVisible();
  const before = (await game.session()).daily!.current!;
  await page.reload();
  await expect(page.getByText(/clock starts in/i)).toBeVisible();
  await expect(game.input).toBeFocused();
  expect((await game.session()).daily!.current).toMatchObject({
    startsAt: before.startsAt,
    deadlineAt: before.deadlineAt,
  });
  await game.skipCountdown(server);
  await game.running(0);
});

test('5b. reload while answering: the clock runs on from the server deadline', async ({ page, game, server }) => {
  await game.openLanding();
  await page.keyboard.press('Enter');
  await game.skipCountdown(server);
  await game.running(0);
  await page.waitForTimeout(1_500);
  const { deadlineAt } = (await game.session()).daily!.current!;
  await page.reload();
  await game.running(0);
  await expect(game.input).toBeFocused();
  const before = await game.session();
  expect(before.daily!.current!.deadlineAt).toBe(deadlineAt);
  const shown = Number.parseInt(await page.getByText(/^\d+ s$/).innerText(), 10);
  const after = await game.session();
  // The figure was read between the two calls, so it lies between them, give or take its rounding.
  expect(shown).toBeLessThanOrEqual(Math.ceil((deadlineAt - before.serverNow) / 1000) + 1);
  expect(shown).toBeGreaterThanOrEqual(Math.floor((deadlineAt - after.serverNow) / 1000) - 1);
  expect(shown).toBeLessThanOrEqual(24);
  await game.say('Red');
  await game.expectVerdict('Consensus', 'Red', 100);
});

test('5f. reload with a suggestion showing: Enter still confirms it', async ({ page, game, server }) => {
  await game.openLanding();
  await page.keyboard.press('Enter');
  await game.skipCountdown(server);
  await game.running(0);
  await game.say('Purpel');
  await expect(page.getByRole('button', { name: 'Confirm' })).toBeVisible();
  await page.reload();
  await expect(game.status(/Did you mean Purple\? Press Enter to confirm/)).toBeVisible();
  await expect(game.input).toBeFocused();
  await page.keyboard.press('Enter');
  await game.expectVerdict('Off-Index', 'Purple', 300);
});

test('5c. reload on the verdict and between rounds', async ({ page, game, server }) => {
  await game.openLanding();
  await page.keyboard.press('Enter');
  await game.skipCountdown(server);
  await game.running(0);
  await game.say('Magenta');
  await game.expectVerdict('Edge', 'Magenta', 600);
  await page.reload();
  await game.expectVerdict('Edge', 'Magenta', 600);
  await expect(game.nextButton).toBeFocused();
  // Between rounds there is no clock.
  await page.waitForTimeout(500);
  expect((await game.session()).daily!.phase).toBe('idle');
  await game.advance();
  await game.skipCountdown(server);
  await game.running(1);
  expect((await game.session()).daily!.total).toBe(600);
});

test('5d. reload on the results', async ({ page, game }) => {
  await game.seed(['Red', 'Rust', 'UBS', 'Zeta', 'Hafnium', 'Medlar', null]);
  await game.open();
  await expect(game.complete).toBeVisible();
  await page.reload();
  await expect(game.complete).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Contrarian' })).toBeVisible();
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(8);
});

test('5e. two tabs follow the same server', async ({ page, game, context, problems, server }) => {
  // The tab that loses the race is told so with a 409 and redraws.
  problems.allow(/409/);
  await game.openLanding();
  await page.keyboard.press('Enter');
  await game.skipCountdown(server);
  await game.running(0);
  const other = await context.newPage();
  await other.goto('/');
  await expect(other.getByRole('textbox', { name: 'Name a colour.' })).toBeEditable();
  await game.say('Red');
  await game.expectVerdict('Consensus', 'Red', 100);
  await other.keyboard.type('Magenta');
  await other.keyboard.press('Enter');
  const verdict = other.getByRole('region', { name: 'Result', exact: true });
  await expect(verdict.getByRole('heading', { name: 'Consensus' })).toBeVisible();
  expect((await game.session()).daily!.total).toBe(100);
  await page.bringToFront();
  await game.advance();
  await game.skipCountdown(server);
  await game.running(1);
});
