import { expect, test } from '@playwright/test';
import { enter } from '../helpers/layout';

/** The second press of a double-click that opened a dialog lands on its backdrop or its Close button. */

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
])
  test(`19. a double-click opens a dialog and leaves it open at ${viewport.width} × ${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const dialog = page.getByRole('dialog');
    const close = dialog.getByRole('button', { name: /^close/i });
    await enter(page, 'landing');
    for (const opener of [page.locator('.q-header__help'), page.locator('.landing-foot .q-btn')]) {
      await opener.dblclick();
      await page.waitForTimeout(400);
      await expect(dialog).toBeVisible();
      // Its own presses count at once.
      await close.click();
      await expect(dialog).toBeHidden();
    }
    await page.unrouteAll();
    await enter(page, 'results');
    const view = page.getByRole('button', { name: /^View all/ });
    for (const opener of [view.first(), view.last()]) {
      await opener.dblclick();
      await page.waitForTimeout(400);
      await expect(dialog).toBeVisible();
      if (viewport.width < 768) await close.click();
      // Wide sheets: a press outside.
      else await page.mouse.click(8, 8);
      await expect(dialog).toBeHidden();
    }
  });

test.describe('touch', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('19. two quick taps leave the help open', async ({ page }) => {
    await enter(page, 'landing');
    const { x, y, width, height } = (await page.locator('.q-header__help').boundingBox())!;
    await page.touchscreen.tap(x + width / 2, y + height / 2);
    await page.waitForTimeout(100);
    await page.touchscreen.tap(x + width / 2, y + height / 2);
    await page.waitForTimeout(400);
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: /^close/i }).tap();
    await expect(page.getByRole('dialog')).toBeHidden();
  });
});

test.describe('landing on a phone lying down', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 } });

  test('19. How it works is a full touch target', async ({ page }) => {
    await enter(page, 'landing');
    const link = (await page.locator('.landing-foot .q-btn').boundingBox())!;
    expect(link.height).toBeGreaterThanOrEqual(44);
    expect(link.y + link.height).toBeLessThanOrEqual(390);
  });
});
