import { expect, test } from '@playwright/test';
import { enter, resize } from '../helpers/layout';

/** Who hosts the game stands under the landing and the results, and in How it works. Never beside a running clock. */

const SIZES = [
  [320, 568],
  [390, 844],
  [768, 1024],
  [1280, 720],
  [1440, 900],
] as const;

for (const state of ['landing', 'results', 'help'])
  test(`20. ${state}: hosted by Sniper, with a link`, async ({ page }) => {
    await enter(page, state);
    const link = page.locator(state === 'help' ? 'dialog .q-credits' : '.q-credits').first();
    for (const [width, height] of SIZES) {
      await resize(page, width, height);
      await link.scrollIntoViewIfNeeded();
      await expect(link).toBeInViewport({ ratio: 1 });
      await expect(link).toContainText('Hosted by Sniper');
      await expect(link).toHaveAttribute('href', 'https://snipertechnologies.com');
    }
  });

test('20. no way out of the page while the clock runs', async ({ page }) => {
  await enter(page, 'round-ambiguous-cds');
  await expect(page.locator('.q-credits')).toHaveCount(0);
});
