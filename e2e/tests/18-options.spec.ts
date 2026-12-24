import { expect, type Page, test } from '@playwright/test';
import { enter, LONG_OPTIONS, resize } from '../helpers/layout';

/** The options of an ambiguous answer: each is shown whole or can be brought into view, and nothing moves for them. */

const SIZES = [
  [320, 568],
  [390, 844],
  [390, 430],
  [568, 320],
  [844, 240],
  [844, 390],
  [800, 600],
  [768, 1024],
  [1024, 768],
  [1280, 720],
  [1440, 900],
] as const;
const chips = (page: Page) => page.locator('.q-status__actions .q-chip');
const turn = (page: Page) => page.locator('.q-options__turn');

/** The chips that stand wholly inside the row and the window. */
const whole = (page: Page) =>
  page.locator('.q-status__actions').evaluate((row) => {
    const { left, right } = row.getBoundingClientRect();
    return [...row.children].flatMap((chip) => {
      const q = chip.getBoundingClientRect();
      const shown = q.left >= Math.max(0, left) - 1 && q.right <= Math.min(window.innerWidth, right) + 1;
      return shown ? [chip.textContent] : [];
    });
  });
const left = (page: Page) => page.locator('.q-status__actions').evaluate((row) => Math.round(row.scrollLeft));

test.use({ contextOptions: { reducedMotion: 'reduce' } });

for (const [state, scrollsAt] of [
  ['round-ambiguous-bernoulli', [320]],
  ['round-ambiguous-cds', []],
] as const)
  test(`18. ${state}: every option in view at once`, async ({ page }) => {
    await enter(page, state);
    for (const [width, height] of SIZES) {
      if ((scrollsAt as readonly number[]).includes(width)) continue;
      await resize(page, width, height);
      expect(await whole(page), `${width}x${height}`).toHaveLength(await chips(page).count());
      await expect(turn(page)).toBeHidden();
    }
  });

test('18. four long options: mouse, wheel and keys reach each of them', async ({ page }) => {
  await enter(page, 'round-ambiguous-long');
  let scrolled = 0;
  for (const [width, height] of SIZES) {
    const at = `${width}x${height}`;
    await resize(page, width, height);
    if ((await whole(page)).length === 4) {
      await expect(turn(page), at).toBeHidden();
      continue;
    }
    scrolled++;
    // The button: on to the end, and back to the start.
    await expect(turn(page), at).toBeInViewport({ ratio: 1 });
    const seen = new Set(await whole(page));
    for (let i = 0; i < 4 && seen.size < 4; i++) {
      await turn(page).click();
      for (const text of await whole(page)) seen.add(text);
    }
    expect([...seen].sort(), at).toEqual([...LONG_OPTIONS].sort());
    await expect(page.locator('.q-strip__input'), 'the box keeps the focus').toBeFocused();
    await page.locator('.q-status__actions').evaluate((row) => row.scrollTo(row.scrollWidth, 0));
    await expect(page.locator('.q-options')).not.toHaveAttribute('data-after');
    await turn(page).click();
    await expect.poll(() => left(page), at).toBe(0);
    // An ordinary wheel.
    await chips(page).first().hover();
    await page.mouse.wheel(0, 3000);
    await expect.poll(() => whole(page), at).toContain(LONG_OPTIONS.at(-1));
    await page.mouse.wheel(0, -3000);
    await expect.poll(() => whole(page), at).toContain(LONG_OPTIONS[0]);
    // Tab.
    await page.locator('.q-strip__key').focus();
    for (const option of LONG_OPTIONS) {
      await page.keyboard.press('Tab');
      await expect(page.getByRole('button', { name: option })).toBeFocused();
      await expect.poll(() => whole(page), `${at} ${option}`).toContain(option);
    }
    await page.locator('.q-strip__input').focus();
  }
  expect(scrolled).toBeGreaterThan(0);
});

test('18. nothing moves when the options appear', async ({ page }) => {
  const places = () =>
    page.evaluate(() =>
      ['.stage-lead', '.stage-timer', '.stage-strip', '.stage-status', '.stage-sky'].map((s) => {
        const { left, top, width, height } = document.querySelector(s)!.getBoundingClientRect();
        return [s, left, top, width, height].join(' ');
      }),
    );
  const measure = async (state: string) => {
    await page.unrouteAll();
    await enter(page, state);
    const all: string[][] = [];
    for (const [width, height] of SIZES) {
      await resize(page, width, height);
      all.push(await places());
    }
    return all;
  };
  const before = await measure('round');
  expect(await measure('round-ambiguous-long')).toEqual(before);
});

test.describe('touch', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 568 } });

  test('18. a finger reaches the last of four long options', async ({ page }) => {
    await enter(page, 'round-ambiguous-long');
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [844, 390],
    ] as const) {
      await resize(page, width, height);
      const row = (await page.locator('.q-status__actions').boundingBox())!;
      const cdp = await page.context().newCDPSession(page);
      if (await turn(page).isVisible()) {
        const size = (await turn(page).boundingBox())!;
        expect(Math.min(size.width, size.height)).toBeGreaterThanOrEqual(44);
        const y = row.y + row.height / 2;
        const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) =>
          cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y }] });
        for (let i = 0; i < 6; i++) {
          await touch('touchStart', row.x + row.width - 40);
          for (let x = row.width - 50; x > 20; x -= 10) await touch('touchMove', row.x + x);
          await touch('touchEnd');
        }
      }
      await expect.poll(() => whole(page), `${width}x${height}`).toContain(LONG_OPTIONS.at(-1));
    }
  });
});
