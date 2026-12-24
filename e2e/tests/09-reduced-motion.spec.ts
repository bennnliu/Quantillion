import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/test';

/** Samples a value on every frame for a while and returns the distinct ones, in order. */
const distinctValues = (page: Page, ms: number, read: string) =>
  page.evaluate(
    ([duration, body]) =>
      new Promise<string[]>((resolve) => {
        const get = new Function(`return ${body}`) as () => string;
        const seen: string[] = [];
        const start = performance.now();
        const step = () => {
          const value = String(get());
          if (seen.at(-1) !== value) seen.push(value);
          if (performance.now() - start < Number(duration)) requestAnimationFrame(step);
          else resolve(seen);
        };
        step();
      }),
    [String(ms), read] as const,
  );

/** The drawn length of the timer line: its outline changes with the time that is left. */
const timerWidth = `(() => {
  const label = [...document.querySelectorAll('span')].find((e) => /^\\d+ s$/.test(e.textContent) && !e.children.length);
  let root = label;
  while (root && !root.querySelector('i')) root = root.parentElement;
  return [...root.querySelectorAll('i')].map((e) => Math.round(e.getBoundingClientRect().width)).reduce((a, b) => Math.max(a, b), 0);
})()`;

test('9a. the timer steps once a second', async ({ page, game }) => {
  await game.begin();
  await page.waitForTimeout(500);
  const widths = await distinctValues(page, 2_100, timerWidth);
  expect(widths.length).toBeGreaterThanOrEqual(2);
  expect(widths.length).toBeLessThanOrEqual(4);
});

test('9b. the verdict is drawn at once: no frames, no counting up', async ({ page, game }) => {
  await game.begin();
  await game.say('Smaragdine');
  await expect(game.verdict).toBeVisible();
  const durations = () =>
    page.evaluate(() =>
      document
        .getAnimations()
        .filter((a) => a.playState === 'running')
        .map((a) => Number(a.effect?.getComputedTiming().duration)),
    );
  // One 150 ms fade is allowed. On a busy machine it can end late, so wait for it rather than for a fixed time.
  expect((await durations()).filter((ms) => ms > 150)).toEqual([]);
  await expect.poll(durations).toEqual([]);
  await expect(game.verdict).toContainText('+$1,000');
  const first = await page.screenshot({ animations: 'allow' });
  await page.waitForTimeout(900);
  const second = await page.screenshot({ animations: 'allow' });
  expect(second.equals(first), 'the page is still').toBe(true);
});

test('9c. the final total stands from the first frame', async ({ page, game }) => {
  await game.seed(['Smaragdine', 'Kotlin', 'Nomura', 'Zeta', 'Bismuth', 'Quince']);
  await game.open();
  await game.advance();
  await game.running(6);
  await game.say('Loire');
  await expect(game.resultsButton).toBeVisible();
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    const step = () => {
      const heading = [...document.querySelectorAll('h1')].find((h) => /complete$/i.test(h.textContent ?? ''));
      const total = heading?.parentElement?.querySelector('p')?.textContent;
      if (total && seen.at(-1) !== total) seen.push(total);
      requestAnimationFrame(step);
    };
    step();
  });
  await game.advance();
  await expect(game.complete).toBeVisible();
  await page.waitForTimeout(700);
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  expect(seen).toHaveLength(1);
  expect(seen[0]).toContain('$4,600');
});

test.describe('with motion', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  test('9d. the timer flows and the tower is drawn over time', async ({ page, game }) => {
    await game.begin();
    expect((await distinctValues(page, 2_000, timerWidth)).length).toBeGreaterThan(8);
    await game.say('Smaragdine');
    await expect(game.verdict).toBeVisible();
    const first = await page.screenshot({ animations: 'allow' });
    await page.waitForTimeout(1_000);
    expect((await page.screenshot({ animations: 'allow' })).equals(first)).toBe(false);
  });
});
