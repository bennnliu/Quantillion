import { isAnswer, isClose, recordRequests } from '../helpers/game';
import { expect, test } from '../helpers/test';

// Full-length rounds; the test runs the clock down itself (see Game.runDownClock).
test.beforeEach(async ({ page }) => page.clock.install());

test('4a. an empty box at zero: no fill', async ({ page, game, server }) => {
  await game.begin();
  const requests = recordRequests(page);
  await game.runDownClock(server);
  await game.expectVerdict('No Fill', 'No Fill', 0);
  await expect(page.getByText('The clock closed before an answer landed.', { exact: true })).toBeVisible();
  await expect(game.nextButton).toBeFocused();
  expect(requests.filter(isClose)).toHaveLength(1);
  expect(requests.filter(isAnswer)).toHaveLength(0);
});

test('4b. unsent valid text at zero is sent once and scores', async ({ page, game, server }) => {
  await game.begin();
  const requests = recordRequests(page);
  await page.keyboard.type('Gamboge');
  await game.runDownClock(server);
  await game.expectVerdict('Dark Pool', 'Gamboge', 850);
  expect(requests).toHaveLength(1);
  expect(requests[0]!.postDataJSON()).toMatchObject({ text: 'Gamboge', final: true });
});

test('4c. unsent text that is not on the sheet: no fill, nothing suggested', async ({ page, game, server }) => {
  await game.begin();
  const requests = recordRequests(page);
  await page.keyboard.type('Purpel');
  await game.runDownClock(server);
  await game.expectVerdict('No Fill', null, 0);
  await expect(page.getByText(/did you mean/i)).toHaveCount(0);
  await expect(page.getByText('Purple')).toHaveCount(0);
  expect(requests).toHaveLength(1);
});

test('4d. text that was already refused is not sent again', async ({ page, game, server }) => {
  await game.begin();
  await game.say('zebra');
  await expect(game.status('“zebra” is not on this sheet.')).toBeVisible();
  const requests = recordRequests(page);
  await game.runDownClock(server);
  await game.expectVerdict('No Fill', null, 0);
  expect(requests.filter(isClose)).toHaveLength(1);
  expect(requests.filter(isAnswer)).toHaveLength(0);
});

test('4e. the box is locked while the round settles', async ({ page, game, server }) => {
  await game.begin();
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/close', async (route) => {
    await held;
    await route.continue();
  });
  await game.runDownClock(server);
  await expect(game.status('Clock closed. Settling…')).toBeVisible();
  await expect(game.input).not.toBeEditable();
  release();
  await game.expectVerdict('No Fill', null, 0);
});

test('4f. a page left alone past the deadline comes back to the verdict', async ({ page, game, server }) => {
  await game.begin();
  const { deadlineAt } = (await game.session()).daily!.current!;
  await page.goto('about:blank');
  // Past the server's grace period.
  await server.setClock(deadlineAt + 2_000);
  await game.open();
  await game.expectVerdict('No Fill', null, 0);
  await expect(game.nextButton).toBeVisible();
});

test('7g. still offline at zero: the banner, then the verdict from the server', async ({ page, game, problems, server }) => {
  problems.allow(/ERR_FAILED|request failed/);
  await game.begin();
  await page.route('**/api/**', (route) => route.abort());
  await page.keyboard.type('Red');
  await page.keyboard.press('Enter');
  await expect(game.status('Connection lost. Retrying…')).toBeVisible();
  // The clock reaches zero while the line is still down.
  const { deadlineAt } = (await game.session()).daily!.current!;
  await game.runDownClock(server);
  const banner = page.getByText('Connection lost. Your sheet is saved on the server.');
  await expect(banner).toBeVisible({ timeout: 30_000 });
  const retry = page.getByRole('button', { name: 'Retry' });
  await retry.click();
  await expect(banner).toBeVisible();
  await page.unroute('**/api/**');
  // Past the server's grace period the round is over for good.
  await server.setClock(deadlineAt + 2_000);
  await expect.poll(async () => (await game.session()).daily?.current ?? null).toBeNull();
  await retry.click();
  await game.expectVerdict('No Fill', null, 0);
  await expect(banner).toBeHidden();
  await game.advance();
  await game.running(1);
});
