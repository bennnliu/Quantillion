import type { Page } from '@playwright/test';
import { FIXTURES } from '../helpers/content';
import { expect, test } from '../helpers/test';

const box = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const { top, bottom, left, right, height } = el.getBoundingClientRect();
      return { top, bottom, left, right, height };
    });
// The smallest a hero may be: its box, axis and spire included.
const PHONES = [
  { width: 390, height: 844, hero: 370 },
  { width: 375, height: 667, hero: 280 },
  { width: 320, height: 568, hero: 200 },
  { width: 390, height: 430, hero: 170 },
  { width: 844, height: 390, hero: 170 },
];

for (const { hero, ...viewport } of PHONES) {
  test(`14. the new tower leads the reveal at ${viewport.width} × ${viewport.height}, on one scale`, async ({
    page,
    game,
  }) => {
    await page.setViewportSize(viewport);
    const scales: number[] = [];
    for (const [round, tier] of (['darkpool', 'fattail'] as const).entries()) {
      await game.seed([FIXTURES[round]![tier]]);
      await page.goto('/');
      await expect(game.nextButton).toBeInViewport({ ratio: 1 });
      await game.settled();
      const tower = await box(page, '.rv-hero svg');
      const name = await box(page, '.rv-name');
      const strip = await box(page, '.stage-strip');
      expect(tower.height, tier).toBeGreaterThanOrEqual(hero);
      expect(tower.top, 'clear of the strip').toBeGreaterThanOrEqual(strip.bottom);
      expect(name.bottom, 'the tier is readable at once').toBeLessThanOrEqual(viewport.height);
      expect(tower.bottom <= name.top + 1 || tower.right <= name.left, 'clear of the words').toBe(true);
      scales.push(tower.height);
    }
    expect(scales[0], 'Dark Pool and Fat Tail share a scale').toBe(scales[1]);
  });
}

// Zoomed pages and split screens. Score, tier and Next come first; the tower and the notes follow.
for (const viewport of [
  { width: 320, height: 330 },
  { width: 844, height: 240 },
]) {
  test(`14. Next needs no scrolling at ${viewport.width} × ${viewport.height}`, async ({ page, game }) => {
    await page.setViewportSize(viewport);
    for (const [round, tier] of (['consensus', 'fattail'] as const).entries()) {
      await game.seed([FIXTURES[round]![tier]]);
      await page.goto('/');
      await expect(game.nextButton).toBeInViewport({ ratio: 1 });
      await expect(page.locator('.rv-name')).toBeInViewport({ ratio: 1 });
      await expect(page.locator('.rv-score')).toBeInViewport({ ratio: 1 });
      await game.settled();
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      const [tower, next] = [await box(page, '.rv-hero svg'), await box(page, '.rv-next')];
      expect(tower.top >= next.bottom - 1 || tower.right <= next.left, 'clear of the button').toBe(true);
    }
  });
}

test('14. the skyline fills the sheet at 1440 × 900 during the reveal', async ({ page, game }) => {
  await game.seed([FIXTURES[0]!.fattail]);
  await page.goto('/');
  await expect(game.nextButton).toBeVisible();
  await game.settled();
  const [sky, words] = [await box(page, '.stage-sky'), await box(page, '.rv-verdict')];
  // The box is shared with the round and the results, so towers keep one scale throughout (test 16).
  expect(sky.height).toBeGreaterThanOrEqual(420);
  expect(words.bottom).toBeLessThanOrEqual(sky.top + 4);
});
