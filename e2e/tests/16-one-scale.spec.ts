import { FIXTURES } from '../helpers/content';
import { expect, test } from '../helpers/test';

/**
 * On a wide sheet the round, the reveal and the results share one box for the drawing, so finished towers never move
 * or change their scale between two screens.
 */
for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
]) {
  test(`16. standing towers never move at ${viewport.width} × ${viewport.height}`, async ({ page, game }) => {
    await page.setViewportSize(viewport);
    const sky = () =>
      page.locator('.stage-sky').evaluate((el) => {
        const { left, top, width, height } = el.getBoundingClientRect();
        return [left, top, width, height].map((n) => Math.round(n));
      });
    await game.seed(FIXTURES.slice(0, 6).map((p) => p.darkpool));
    await page.goto('/');
    await expect(game.nextButton).toBeVisible();
    await game.settled();
    const reveal = await sky();
    await page.waitForTimeout(450); // The reveal ignores Enter for its first 400 ms.
    await page.keyboard.press('Enter');
    await game.running(6);
    expect(await sky(), 'round').toEqual(reveal);
    await game.say(FIXTURES[6]!.fattail);
    await expect(game.resultsButton).toBeVisible();
    await game.settled();
    expect(await sky(), 'last reveal').toEqual(reveal);
    const words = await page.locator('.rv-verdict').evaluate((el) => el.getBoundingClientRect().bottom);
    expect(words, 'words stand clear of the drawing').toBeLessThanOrEqual(reveal[1]! + 4);
    await page.waitForTimeout(450); // The reveal ignores Enter for its first 400 ms.
    await page.keyboard.press('Enter');
    await expect(game.complete).toBeVisible();
    expect(await sky(), 'results').toEqual(reveal);
    await page.reload();
    await expect(game.complete).toBeVisible();
    expect(await sky(), 'results of a returning player').toEqual(reveal);
  });
}
