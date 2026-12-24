import { promptAt } from '../helpers/content';
import { isAnswer, isStart, recordRequests } from '../helpers/game';
import { expect, test } from '../helpers/test';

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
  test.describe(`motion: ${reducedMotion}`, () => {
    test.use({ contextOptions: { reducedMotion } });

    test('8a. a held Enter submits once and never skips a verdict', async ({ page, game }) => {
      const { keyboard } = page;
      await game.openLanding();
      const requests = recordRequests(page);
      // Held from the landing page into the round.
      await keyboard.down('Enter');
      for (let i = 0; i < 8; i++) await keyboard.down('Enter');
      await game.running(0);
      for (let i = 0; i < 5; i++) await keyboard.down('Enter');
      await keyboard.up('Enter');
      expect(requests.filter(isStart)).toHaveLength(1);
      expect(requests.filter(isAnswer)).toHaveLength(0);

      await keyboard.type('Red');
      await keyboard.down('Enter');
      const until = Date.now() + 3_500;
      while (Date.now() < until) {
        await keyboard.down('Enter');
        await page.waitForTimeout(33);
      }
      await expect(game.verdict).toBeVisible();
      await keyboard.up('Enter');
      await expect(game.nextButton).toBeVisible();
      expect(requests.filter(isAnswer)).toHaveLength(1);
      expect(requests.filter(isStart)).toHaveLength(1);
      await game.advance();
      await game.running(1);
    });

    test('8b. a rapid double Enter does one thing', async ({ page, game }) => {
      const { keyboard } = page;
      await game.openLanding();
      const requests = recordRequests(page);
      await Promise.all([keyboard.press('Enter'), keyboard.press('Enter')]);
      await game.running(0);
      expect(requests.filter(isStart)).toHaveLength(1);
      await keyboard.type('Red');
      await Promise.all([keyboard.press('Enter'), keyboard.press('Enter'), keyboard.press('Enter')]);
      await game.expectVerdict('Consensus', 'Red', 100);
      await page.waitForTimeout(600);
      await expect(game.verdict).toBeVisible();
      expect(requests.filter(isAnswer)).toHaveLength(1);

      // Double presses from the verdict open one round, and submit nothing in it.
      await expect(async () => {
        await Promise.all([keyboard.press('Enter'), keyboard.press('Enter')]);
        await expect(game.prompt).toHaveText(promptAt(1).text, { timeout: 400 });
      }).toPass({ intervals: [100] });
      await game.running(1);
      expect(requests.filter(isStart)).toHaveLength(2);
      expect(requests.filter(isAnswer)).toHaveLength(1);
      expect((await game.session()).daily!.roundIndex).toBe(1);
    });
  });
}
