import { mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { audit, enter, resize, restore, STATES } from '../helpers/layout';

/**
 * Every state at window sizes between the ones people test, with the longest content the game allows.
 *
 *   npx playwright test -c e2e/playwright.config.ts 15                      a sample of sizes (CI)
 *   LAYOUT_SWEEP=full npx playwright test -c e2e/playwright.config.ts 15    320 to 1920 in steps of 40, all heights
 *   LAYOUT_SHOTS=/tmp/shots   also saves a picture of every size with a problem
 */
const FULL = process.env.LAYOUT_SWEEP === 'full';
const SHOTS = process.env.LAYOUT_SHOTS;

const steps = (from: number, to: number, by: number) =>
  Array.from({ length: Math.floor((to - from) / by) + 1 }, (_, i) => from + i * by);
const WIDTHS = [...steps(320, 1920, 40), 375, 390, 767, 768, 999, 1239, 1366].sort((a, b) => a - b);
const HEIGHTS = [240, 320, 360, 430, 519, 568, 667, 720, 800, 900, 1080];
const SAMPLE = [
  [320, 568],
  [360, 640],
  [360, 740],
  [390, 844],
  [430, 932],
  [390, 430],
  [320, 330],
  [560, 430],
  [568, 320],
  [667, 375],
  [844, 390],
  [844, 240],
  [600, 960],
  [768, 1024],
  [820, 640],
  [960, 700],
  [1024, 768],
  [1080, 900],
  [1160, 1080],
  [1180, 820],
  [1280, 720],
  [1366, 768],
  [1440, 900],
  [1720, 980],
  [1920, 1080],
] as const;
/** With a reader's own text spacing: one of each layout. */
const SPACED = SAMPLE.filter((_, i) => i % 3 === 0);
const SIZES = FULL ? HEIGHTS.flatMap((h) => WIDTHS.map((w) => [w, h] as const)) : SAMPLE;

test.use({ contextOptions: { reducedMotion: 'reduce' } });

for (const name of Object.keys(STATES)) {
  // The drawing with the longest names under it, once more with wider letters.
  const variants = [
    '',
    'text spacing',
    ...(/^(results|results-mixed|reveal-fattail)$/.test(name) ? ['wide letters'] : []),
  ];
  for (const variant of variants) {
    const spacing = variant === 'text spacing';
    test(`15. ${name}${variant && `, ${variant}`}`, async ({ page }) => {
      test.setTimeout(FULL ? 1_800_000 : 60_000);
      await enter(page, name, { spacing, rounded: variant === 'wide letters' });
      const found: string[] = [];
      for (const [width, height] of spacing && !FULL ? SPACED : SIZES) {
        await resize(page, width, height);
        await restore(page, name);
        let problems = await audit(page);
        if (problems.length) {
          // On a busy machine the page may still be settling.
          await page.waitForTimeout(400);
          problems = await audit(page);
        }
        found.push(...problems.map((p) => `${width}x${height} ${p}`));
        if (SHOTS && problems.length) {
          mkdirSync(SHOTS, { recursive: true });
          await page.screenshot({
            path: `${SHOTS}/${name}${variant && `-${variant.replace(' ', '-')}`}-${width}x${height}.png`,
          });
        }
      }
      expect(found).toEqual([]);
    });
  }
}
