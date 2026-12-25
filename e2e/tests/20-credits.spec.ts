import { expect, test } from '@playwright/test';
import { enter, resize } from '../helpers/layout';

/** Who hosts the game stands under the name, whole and on every screen. While a clock runs it is not a link. */

const SIZES = [
  [320, 568],
  [360, 640],
  [390, 844],
  [639, 900],
  [640, 900],
  [768, 1024],
  [1280, 720],
  [1440, 900],
] as const;

for (const state of ['landing', 'round-ambiguous-cds', 'reveal-fattail', 'results'])
  test(`20. ${state}: hosted by, under the name`, async ({ page }) => {
    await enter(page, state);
    const credits = page.locator('.q-header .q-credits');
    for (const [width, height] of SIZES) {
      await resize(page, width, height);
      // A low phone folds the whole masthead away for the verdict.
      if (state.startsWith('reveal') && width < 768 && height < 700) continue;
      await expect(credits, `${width}x${height}`).toBeInViewport({ ratio: 1 });
      const [name, line, sheet] = await Promise.all(
        ['.q-header__mark', '.q-header .q-credits', '.q-header__sheet'].map((s) => page.locator(s).boundingBox()),
      );
      expect(line!.y).toBeGreaterThanOrEqual(name!.y + name!.height - 1);
      expect(line!.x + line!.width).toBeLessThanOrEqual(sheet!.x);
    }
    const link = page.getByRole('link', { name: /^Hosted by snipertechnologies\.com/ });
    if (state.startsWith('round')) await expect(link).toHaveCount(0);
    else await expect(link).toHaveAttribute('href', 'https://snipertechnologies.com');
  });
