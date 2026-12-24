import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { Game, recordRequests } from '../helpers/game';
import { expect, HELD, test } from '../helpers/test';

test.use({ serverOptions: HELD });
test.beforeEach(async ({ page }) => page.clock.install());

async function audit(page: Page, state: string): Promise<void> {
  // Half-faded text would be measured at the wrong contrast.
  await new Game(page).settled();
  // The cast: axe carries the types of an older Playwright.
  const { violations } = await new AxeBuilder({ page: page as never }).analyze();
  const found = violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  expect.soft(found, `axe on ${state}`).toEqual([]);
}

const PHONE = { width: 390, height: 844 };
for (const [device, viewport] of [
  ['desktop', { width: 1440, height: 900 }],
  ['phone', PHONE],
] as const) {
  test.describe(device, () => {
    test.use({ viewport });

    test(`10a. axe: from the landing page to a verdict (${device})`, async ({ page, game, server }) => {
      await game.openLanding();
      await audit(page, 'landing');
      await game.helpButton.click();
      await expect(page.getByRole('dialog', { name: 'How it works' })).toBeVisible();
      await audit(page, 'help');
      await page.keyboard.press('Escape');
      await game.startButton.click();
      await expect(page.getByText(/clock starts in/i)).toBeVisible();
      await audit(page, 'countdown');
      await game.skipCountdown(server);
      await game.running(0);
      await audit(page, 'round');
      await game.say('zebra');
      await expect(game.status('is not on this sheet')).toBeVisible();
      await audit(page, 'unknown');
      await game.say('Purpel');
      await expect(page.getByRole('button', { name: 'Confirm' })).toBeVisible();
      await audit(page, 'suggestion');
      await page.keyboard.press('Enter');
      await expect(game.nextButton).toBeVisible();
      await audit(page, 'verdict');
    });

    test(`10b. axe: choices, fact, results and all answers (${device})`, async ({ page, game, server }) => {
      await game.seed(['Red', 'Python']);
      await game.open();
      await game.advance();
      await game.skipCountdown(server);
      await game.running(2);
      await game.say('Morgan');
      await expect(page.getByRole('button', { name: 'JPMorgan Chase' })).toBeVisible();
      await audit(page, 'ambiguous');
      await game.say('Monte Paschi');
      await expect(game.nextButton).toBeVisible();
      await audit(page, 'Fat Tail verdict');
      await game.seed(['Zeta', 'Hafnium', 'Dragon fruit', null]);
      await page.reload();
      await expect(game.complete).toBeVisible();
      await audit(page, 'results');
      await page
        .getByRole('button', { name: /^View all answers/ })
        .nth(2)
        .click();
      await expect(page.getByRole('dialog').getByRole('table')).toBeVisible();
      await audit(page, 'all answers');
    });
  });
}

test('10c. axe: no connection', async ({ page, game, problems }) => {
  problems.allow(/ERR_FAILED/);
  await page.route('**/api/session', (route) => route.abort());
  await game.open();
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
  await audit(page, 'first load failed');
});

test('10d. focus after every transition, and the tab order', async ({ page, game, server }) => {
  const { keyboard } = page;
  await game.openLanding();
  await expect(game.startButton).toBeFocused();

  // Help: ? opens it, focus stays inside, Esc gives it back.
  const help = page.getByRole('dialog', { name: 'How it works' });
  await keyboard.press('?');
  await expect(help).toBeVisible();
  for (let i = 0; i < 5; i++) {
    await keyboard.press('Tab');
    expect(await help.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }
  await keyboard.press('Shift+Tab');
  expect(await help.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await keyboard.press('Escape');
  await expect(help).toBeHidden();
  await expect(game.startButton).toBeFocused();

  await keyboard.press('Space');
  await expect(page.getByText(/clock starts in/i)).toBeVisible();
  await expect(game.input).toBeFocused();
  await game.skipCountdown(server);
  await game.running(0);
  await expect(game.input).toBeFocused();
  // ? is a character here.
  await keyboard.type('?');
  await expect(game.input).toHaveValue('?');
  await expect(help).toBeHidden();

  await game.say('zebra');
  await expect(game.status('is not on this sheet')).toBeVisible();
  await expect(game.input).toBeFocused();
  await keyboard.press('Tab');
  await expect(game.submitButton).toBeFocused();
  await keyboard.press('Shift+Tab');
  await expect(game.input).toBeFocused();
  await game.say('Red');
  await expect(game.nextButton).toBeFocused();

  // Space works like Enter. One press per step.
  const requests = recordRequests(page);
  await page.waitForTimeout(450);
  await keyboard.press('Space');
  if (await game.verdict.isVisible()) await keyboard.press('Space');
  await expect(game.input).toBeFocused();
  await game.skipCountdown(server);
  await game.running(1);
  expect(requests).toHaveLength(1);

  await game.seed([]);
  await game.say('Python');
  await expect(game.nextButton).toBeFocused();
  await game.seed(['HSBC', 'Zeta', 'Hafnium', 'Dragon fruit', null]);
  await page.reload();
  await expect(game.complete).toBeFocused();
  await keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Copy result' })).toBeFocused();
  await keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Play a practice sheet' })).toBeFocused();
  await keyboard.press('Tab');
  await expect(page.getByRole('link', { name: /^Hosted by Sniper/ })).toBeFocused();
  await keyboard.press('Tab');
  const firstRow = page.getByRole('button', { name: /^View all answers/ }).first();
  await expect(firstRow).toBeFocused();
  await keyboard.press('Enter');
  const answers = page.getByRole('dialog', { name: 'Name a colour.' });
  await expect(answers).toBeVisible();
  await answers.getByRole('button', { name: /^close/i }).click();
  await expect(firstRow).toBeFocused();
});

test('10e. what a screen reader hears', async ({ page, game, server }) => {
  await game.openLanding();
  await page.keyboard.press('Enter');
  await game.skipCountdown(server);
  await game.running(0);
  await expect(game.input).toHaveAccessibleDescription('');
  await game.say('zebra');
  await expect(game.input).toHaveAccessibleDescription(/^“\s?zebra\s?” is not on this sheet\. Try another\.$/);
  await game.say('Teal');
  await expect(
    game.status(
      'Teal. Crowded Trade. It felt clever. Everyone else thought so too. Plus 150 dollars. Total 150 dollars.',
    ),
  ).toHaveCount(1);
  await game.advance();
  await expect(page.getByText('Prompt 2 of 7. Profit 150 dollars.')).toHaveCount(1);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});
