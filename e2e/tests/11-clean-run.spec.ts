import type { Page } from '@playwright/test';
import { promptAt } from '../helpers/content';
import { expectOnScreen } from '../helpers/game';
import { expect, HELD, test } from '../helpers/test';

test.use({ serverOptions: HELD });

// Every test in this suite fails on console errors, warnings and failed requests: see helpers/problems.ts.

interface Shift {
  value: number;
  sources: string[];
}

/** Counts shifts next to key presses too, which the browser's own score leaves out. */
const watchShifts = (page: Page) =>
  page.addInitScript(() => {
    const shifts: Shift[] = [];
    Object.assign(window, { shifts });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as { value: number; sources: { node?: Element }[] }[])
        shifts.push({ value: entry.value, sources: entry.sources.map((s) => s.node?.className?.toString() ?? '?') });
    }).observe({ type: 'layout-shift', buffered: true });
  });
const takeShifts = (page: Page) => page.evaluate(() => (window as unknown as { shifts: Shift[] }).shifts.splice(0));

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
  { width: 390, height: 430 },
  { width: 320, height: 568 },
];

for (const viewport of VIEWPORTS) {
  const touch = viewport.width < 768;
  test.describe(`${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport, hasTouch: touch, isMobile: touch, contextOptions: { reducedMotion: 'no-preference' } });

    test(`11. ${viewport.width}×${viewport.height}: everything on screen, nothing jumps`, async ({ page, game, server }) => {
      await page.clock.install();
      await watchShifts(page);
      await game.openLanding();
      await expectOnScreen(page, page.getByRole('heading', { level: 1 }), game.startButton);
      await game.startButton.click();
      await expect(game.prompt).toBeVisible();
      await expect(game.input).toBeFocused();
      // The change of screen is a movement on purpose; the round itself starts here.
      await game.settled();
      await takeShifts(page);
      await game.skipCountdown(server);
      await game.running(0);
      const clock = page.getByText(/^\d+ s$/);
      const scope = page.getByText('Fixture prompt for tests. Plain colour names.');
      const onScreen = () => expectOnScreen(page, game.prompt, scope, clock, game.input, game.submitButton);
      await onScreen();
      await game.say('zebra stripes on a very long answer that fills the whole box');
      await expect(game.status('is not on this sheet')).toBeInViewport({ ratio: 0.99 });
      await onScreen();
      await game.say('Purpel');
      await expectOnScreen(page, page.getByRole('button', { name: 'Confirm' }));
      await game.say('Smaragdin');
      await expect(game.status('Close. Check the spelling')).toBeInViewport({ ratio: 0.99 });
      await onScreen();
      const shifts = await takeShifts(page);
      const sum = shifts.reduce((total, s) => total + s.value, 0);
      expect(sum, JSON.stringify(shifts)).toBeLessThan(0.05);

      await game.say(promptAt(0).fattail);
      await expect(game.nextButton).toBeVisible();
      await expectOnScreen(page, game.nextButton, game.verdict.getByRole('heading', { name: 'Fat Tail' }));
      await game.advance();
      await game.skipCountdown(server);
      await game.running(1);
    });
  });
}

test('11b. the page loads nothing from other sites', async ({ page, game, baseURL, server }) => {
  await page.clock.install();
  const foreign: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith(baseURL!) && !/^(data|blob):/.test(r.url())) foreign.push(r.url());
  });
  await game.openLanding();
  await page.keyboard.press('Enter');
  await game.skipCountdown(server);
  await game.running(0);
  await game.say('Red');
  await expect(game.nextButton).toBeVisible();
  expect(foreign).toEqual([]);
});
