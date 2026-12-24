import type { Locator } from '@playwright/test';
import { promptAt } from '../helpers/content';
import { expectOnScreen } from '../helpers/game';
import { expect, test } from '../helpers/test';

test.use({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
  deviceScaleFactor: 2,
  contextOptions: { reducedMotion: 'no-preference' },
});

/** The area that takes a tap can be larger than the drawn button. */
const touchable = (button: Locator) =>
  button.evaluate((el) => {
    const { left, top, width, height } = el.getBoundingClientRect();
    const [x, y] = [left + width / 2, top + height / 2];
    return [
      [x, y - 21.5],
      [x, y + 21.5],
      [x - 21.5, y],
      [x + 21.5, y],
    ].every(([px, py]) => el.contains(document.elementFromPoint(px!, py!)));
  });

test('2. a full daily run by touch at 390 × 844', async ({ page, game }) => {
  test.setTimeout(240_000);
  await game.openLanding();
  // The keyboard must not pop up by itself.
  await expect(page.locator(':focus')).toHaveCount(0);
  await game.startButton.tap();

  for (let round = 0; round < 7; round++) {
    await expect(game.prompt).toHaveText(promptAt(round).text);
    // The tap itself focused the input, or iOS would keep its keyboard closed.
    await expect(game.input).toBeFocused();
    await game.running(round);
    await expectOnScreen(page, game.prompt, game.input, game.submitButton);
    expect(await touchable(game.submitButton), 'the touch target is 44 px in every direction').toBe(true);

    if (round === 2) {
      // A suggestion and a choice, by finger.
      await game.input.fill('Nomurra');
      await game.submitButton.tap();
      await page.getByRole('button', { name: 'Confirm' }).tap();
      await game.expectVerdict('Edge', 'Nomura', 600);
    } else {
      await game.input.fill(promptAt(round).edge);
      await game.submitButton.tap();
      await game.expectVerdict('Edge', promptAt(round).edge, 600);
    }
    const next = round < 6 ? game.nextButton : game.resultsButton;
    // The focus leaves the input, so the keyboard closes.
    await expect(next).toBeFocused();
    await expectOnScreen(page, next);
    if (round === 0) {
      // A tap on the paper finishes the drawing but does not move on.
      await page.waitForTimeout(450);
      await page.touchscreen.tap(195, 300);
      await expect(game.verdict).toBeVisible();
    }
    await expect(async () => {
      if (await next.isVisible()) await next.tap({ timeout: 1_000 });
      await expect(game.verdict).toBeHidden({ timeout: 500 });
    }).toPass({ intervals: [100], timeout: 10_000 });
  }

  await expect(game.complete).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Alpha Hunter' })).toBeVisible();
  await page.getByRole('button', { name: 'View all answers: Bank' }).tap();
  const dialog = page.getByRole('dialog', { name: 'Name a bank.' });
  await expect(dialog.getByRole('row', { name: /Nomura/ })).toContainText(/yours/i);
  await dialog.getByRole('button', { name: /^close/i }).tap();
  await expect(dialog).toBeHidden();
});
