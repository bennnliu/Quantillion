import { isAnswer, recordRequests } from '../helpers/game';
import { PINNED_NOW } from '../helpers/server';
import { expect, test } from '../helpers/test';

test('7a. dropped answer requests are retried with the same attempt id', async ({ page, game, problems }) => {
  problems.allow(/ERR_FAILED/);
  await game.begin();
  const requests = recordRequests(page);
  let drops = 2;
  await page.route('**/answer', (route) => (drops-- > 0 ? route.abort() : route.continue()));
  await game.say('Teal');
  await expect(game.status('Connection lost. Retrying…')).toBeVisible();
  await game.expectVerdict('Crowded Trade', 'Teal', 150);
  await expect(game.status('Connection lost.')).toHaveCount(0);
  const ids = requests.filter(isAnswer).map((r) => r.postDataJSON().attemptId);
  expect(ids).toHaveLength(3);
  expect(new Set(ids).size).toBe(1);
});

test('7b. a lost reply never scores twice', async ({ page, game, problems }) => {
  problems.allow(/ERR_FAILED/);
  await game.begin();
  let lost = false;
  await page.route('**/answer', async (route) => {
    if (lost) return route.continue();
    lost = true;
    await route.fetch();
    await route.abort();
  });
  await game.say('Magenta');
  await game.expectVerdict('Edge', 'Magenta', 600);
  const { daily } = await game.session();
  expect(daily).toMatchObject({ total: 600, roundIndex: 1 });
});

test('7c. offline during a round, then back', async ({ page, game, context, problems }) => {
  problems.allow(/ERR_INTERNET_DISCONNECTED/);
  await game.begin();
  const banner = page.getByText('You are offline.');
  await context.setOffline(true);
  await expect(banner).toBeVisible();
  await game.say('Red');
  await page.waitForTimeout(700);
  await expect(game.verdict).toBeHidden();
  await context.setOffline(false);
  await expect(banner).toBeHidden();
  await game.expectVerdict('Consensus', 'Red', 100);
});

test('7d. a failed start says so in place, and the next try works', async ({ page, game, problems }) => {
  problems.allow(/\b500\b/);
  await game.openLanding();
  const fail = () =>
    page.route('**/api/runs**', (route) =>
      route.fulfill({ status: 500, json: { error: { code: 'INTERNAL', message: 'x' }, serverNow: PINNED_NOW } }),
    );
  const message = page.getByRole('alert').filter({ hasText: /^Couldn[’']t open the prompt\. Try again\.$/ });
  await fail();
  await page.keyboard.press('Enter');
  await expect(message).toBeVisible();
  await page.unroute('**/api/runs**');
  await expect(game.startButton).toBeEnabled();
  await game.startButton.click();
  await game.running(0);
  await game.say('Red');

  await expect(game.nextButton).toBeFocused();
  await page.route('**/start', (route) =>
    route.fulfill({ status: 500, json: { error: { code: 'INTERNAL', message: 'x' }, serverNow: PINNED_NOW } }),
  );
  await expect(async () => {
    await page.keyboard.press('Enter');
    await expect(message).toBeVisible({ timeout: 500 });
  }).toPass({ intervals: [100] });
  await page.unroute('**/start');
  await expect(game.nextButton).toBeFocused();
  await game.advance();
  await game.running(1);
});

test('7e. a 401 in the middle of a round is repaired silently', async ({ page, game, problems }) => {
  problems.allow(/\b401\b/);
  await game.begin();
  const requests = recordRequests(page);
  let refused = false;
  await page.route('**/answer', (route) => {
    if (refused) return route.continue();
    refused = true;
    return route.fulfill({ status: 401, json: { error: { code: 'NO_SESSION', message: 'x' }, serverNow: PINNED_NOW } });
  });
  await game.say('Red');
  await game.expectVerdict('Consensus', 'Red', 100);
  expect(requests.map((r) => new URL(r.url()).pathname.split('/').at(-1))).toEqual(['answer', 'session', 'answer']);
});

test('7f. cookies cleared in the middle of a round: a fresh landing page', async ({ game, context, problems }) => {
  problems.allow(/\b(401|404)\b/);
  await game.begin();
  await context.clearCookies();
  await game.say('Red');
  await expect(game.startButton).toBeVisible();
  await game.startButton.click();
  await game.running(0);
});

test('7h. too many requests: a message, and the round goes on', async ({ page, game, problems }) => {
  problems.allow(/\b429\b/);
  await game.begin();
  await page.route('**/answer', (route) => route.fulfill({ status: 429, json: { message: 'Too Many Requests' } }), {
    times: 1,
  });
  await game.say('Red');
  const banner = page.getByText('Too many requests. Wait a moment and try again.');
  await expect(banner).toBeVisible();
  await expect(game.input).toHaveValue('Red');
  await page.keyboard.press('Enter');
  await game.expectVerdict('Consensus', 'Red', 100);
  await expect(banner).toBeHidden();
});

test('7i. the first load fails, then RETRY works', async ({ page, game, problems }) => {
  problems.allow(/ERR_FAILED/);
  await page.route('**/api/session', (route) => route.abort());
  await game.open();
  await expect(page.getByRole('heading', { name: /^Can[’']t reach the exchange\.$/ })).toBeVisible();
  await expect(page.getByText('Check your connection and try again.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry' })).toBeFocused();
  await page.unroute('**/api/session');
  await page.keyboard.press('Enter');
  await expect(game.startButton).toBeVisible();
});

test('7j. no clipboard: the result can be copied by hand', async ({ page, game }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
  await game.seed(['Red', 'Python', 'HSBC', 'Alpha', 'Oxygen', 'Apple', 'Nile']);
  await game.open();
  await page.getByRole('button', { name: 'Copy result' }).click();
  const box = page.getByLabel('Copy this:');
  await expect(box).toBeFocused();
  await expect(box).toHaveValue(/^QUANTILLION No\. 23\n\$700 profit · Index Hugger\n▁▁▁▁▁▁▁\nhttp/);
  expect(await box.evaluate((el: HTMLTextAreaElement) => el.selectionEnd - el.selectionStart)).toBeGreaterThan(40);
});
