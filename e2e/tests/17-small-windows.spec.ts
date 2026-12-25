import { expect, type Page, test } from '@playwright/test';
import { enter, resize } from '../helpers/layout';

/** What a player finds in unusual windows, and on results that have to fit one page. Page and API are answered here. */

const box = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const { top, bottom, left, right } = el.getBoundingClientRect();
      return { top, bottom, left, right };
    });
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);

test.use({ contextOptions: { reducedMotion: 'reduce' } });

const FITS = [
  [1280, 720],
  [1366, 768],
  [1280, 900],
  [1440, 900],
  [1920, 1080],
] as const;
for (const state of ['results', 'results-mixed', 'practice'])
  test(`17. ${state} fit the window with long names`, async ({ page }) => {
    await enter(page, state);
    for (const [width, height] of FITS) {
      await resize(page, width, height);
      // The skyline takes its new size a moment after the window does.
      await expect.poll(() => overflow(page), `${width}x${height}`).toBeLessThanOrEqual(1);
    }
  });

for (const state of ['results', 'practice'])
  test(`17. the box to copy from moves nothing (${state})`, async ({ page }) => {
    await enter(page, state);
    for (const [width, height] of [...FITS, [1024, 768], [768, 1024], [844, 390], [390, 844], [320, 568]] as const) {
      await resize(page, width, height);
      const places = () =>
        Promise.all(['.stage-sky', '.results__table', '.results__buttons'].map((s) => box(page, s))).then(async (b) => {
          const y = await page.evaluate(() => window.scrollY);
          return [await overflow(page), ...b.map((q) => [q.left, q.top + y, q.right, q.bottom + y].map(Math.round))];
        });
      let before = await places();
      await expect
        .poll(async () => {
          const last = before;
          await page.waitForTimeout(100);
          before = await places();
          return before.join() === last.join();
        }, 'the skyline has its new size')
        .toBe(true);
      await page.getByRole('button', { name: 'Copy result' }).click();
      await expect(page.getByLabel('Copy this:')).toBeFocused();
      expect(await places(), `${width}x${height}`).toEqual(before);
      await page.getByRole('button', { name: 'Close' }).click();
      await expect(page.getByLabel('Copy this:')).toBeHidden();
    }
  });

for (const state of ['reveal-fattail', 'reveal-crowded', 'reveal-alias'])
  test(`17. ${state}: name, line, then the button on a phone lying down`, async ({ page }) => {
    await enter(page, state);
    for (const [width, height] of [
      [568, 320],
      [640, 300],
      [667, 325],
      [740, 330],
      [667, 343],
    ] as const) {
      const at = `${width}x${height}`;
      await resize(page, width, height);
      const [strip, name, score, line, next] = await Promise.all(
        ['.stage-strip', '.rv-name', '.rv-score', '.rv-line', '.rv-next .q-btn'].map((s) => box(page, s)),
      );
      expect(name!.top, at).toBeGreaterThanOrEqual(strip!.bottom);
      expect(line!.top, at).toBeGreaterThanOrEqual(name!.bottom);
      // The letters of the figure end above the button, whatever its line box does.
      for (const words of [name, score, line]) expect(next!.top, at).toBeGreaterThanOrEqual(words!.bottom + 6);
      expect(next!.bottom, at).toBeLessThanOrEqual(height);
    }
  });

test('17. a rule is read in full above the keyboard of a phone lying down', async ({ page }) => {
  for (const state of ['round', 'countdown', 'round-ambiguous', 'round-suggest']) {
    await page.unrouteAll();
    await enter(page, state);
    for (const [width, height] of [
      [844, 240],
      [844, 195],
      [740, 200],
    ] as const) {
      await resize(page, width, height);
      const [lead, scope, status] = await Promise.all(
        ['.stage-lead', '.round-scope', '.stage-status'].map((s) => box(page, s)),
      );
      expect(scope!.bottom, `${state} ${width}x${height}`).toBeLessThanOrEqual(lead!.bottom + 1);
      expect(scope!.bottom, `${state} ${width}x${height}`).toBeLessThanOrEqual(status!.top + 1);
      await expect(page.locator('.stage-lead')).not.toHaveAttribute('data-long');
    }
  }
});

test('17. a small landing still says that everyone gets the same prompts', async ({ page }) => {
  await enter(page, 'landing');
  for (const [width, height] of [
    [568, 320],
    [667, 325],
    [320, 568],
  ] as const) {
    await resize(page, width, height);
    await expect(page.getByText('The same seven prompts for everyone.')).toBeInViewport({ ratio: 1 });
  }
});

test.describe('touch', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 } });

  test('17. a device without a keyboard is not told to press keys', async ({ page }) => {
    await enter(page, 'landing');
    for (const [width, height] of [
      [390, 844],
      [844, 390],
      [932, 430],
      [768, 1024],
    ] as const) {
      await resize(page, width, height);
      await expect(page.getByRole('button', { name: /^Break ground/ })).toBeVisible();
      await expect(page.getByText(/press enter/i)).toBeHidden();
    }
  });

  test('17. a search shows its matches above the keyboard', async ({ page }) => {
    await enter(page, 'answers');
    await page.locator('.q-dialog .q-chip', { hasText: 'ALL' }).click();
    const search = page.getByRole('searchbox');
    await search.tap();
    for (const [width, height] of [
      [844, 240],
      [844, 195],
      [740, 200],
      [320, 256],
    ] as const) {
      await page.setViewportSize({ width, height });
      await search.fill('');
      await page.keyboard.type('principles');
      await expect(page.locator('.q-dialog tbody tr')).toHaveCount(1);
      await expect(page.locator('.q-dialog tbody .results-answer')).toBeInViewport({ ratio: 0.5 });
      await expect(search).toBeInViewport({ ratio: 1 });
    }
  });
});

test('17. a mouse and keys: Enter is named', async ({ page }) => {
  await enter(page, 'landing');
  await resize(page, 1440, 900);
  await expect(page.getByText(/press enter to break ground/i)).toBeVisible();
});

test('17. the question of a reveal has air on both sides', async ({ page }) => {
  await enter(page, 'reveal-fattail');
  for (const [width, height] of [
    [1440, 900],
    [1920, 1080],
  ] as const) {
    await resize(page, width, height);
    const [question, strip, pips] = await Promise.all(
      ['.stage-question > span', '.stage-strip', '.stage-progress'].map((s) => box(page, s)),
    );
    expect(strip!.top - question!.bottom, 'below').toBeGreaterThanOrEqual(16);
    expect(question!.top - pips!.bottom, 'above').toBeGreaterThanOrEqual(8);
    const line = await page.locator('.rv-line').evaluate((el) => el.getClientRects()[0]!.height);
    expect(line, 'the line of a Fat Tail stands on one row').toBeLessThan(40);
  }
});

for (const colorScheme of ['light', 'dark'] as const)
  test(`17. forced colours (${colorScheme}): the chosen filter is readable under the pointer`, async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active', colorScheme, reducedMotion: 'reduce' });
    await enter(page, 'answers');
    const chip = page.locator('.q-dialog .q-chip[aria-pressed="true"]');
    const colors = () =>
      chip.evaluate((el) => {
        const { color, backgroundColor } = getComputedStyle(el);
        return { color, backgroundColor };
      });
    await page.mouse.move(0, 0);
    await page.waitForTimeout(200);
    const away = await colors();
    await chip.hover();
    await page.waitForTimeout(200);
    expect(await colors()).toEqual(away);
  });
