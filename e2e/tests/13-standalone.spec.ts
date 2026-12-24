import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test as base, expect } from '@playwright/test';
import { realAnswer } from '../helpers/content';
import { Game } from '../helpers/game';
import { Problems } from '../helpers/problems';
import { PINNED_NOW, ROOT } from '../helpers/server';

const FILE = path.join(ROOT, 'apps/standalone/dist/quantillion.html');

// Plain Playwright: this one needs no server.
base.use({ contextOptions: { reducedMotion: 'reduce' } });

for (const blocked of [false, true]) {
  base(
    `13. the standalone file, ${blocked ? 'storage and clipboard blocked' : 'as it is'}`,
    async ({ page, context }) => {
      base.skip(
        !existsSync(FILE),
        'apps/standalone/dist/quantillion.html is not built: run "npm run standalone" first.',
      );
      base.setTimeout(300_000);
      // The file reads the device's clock: a run at midnight in New York would otherwise change sheets.
      await page.clock.install({ time: PINNED_NOW });
      const problems = new Problems(context);
      const remote: string[] = [];
      page.on('request', (r) => {
        if (/^https?:/.test(r.url())) remote.push(r.url());
      });
      if (blocked) {
        await page.addInitScript(() => {
          const refuse = {
            get() {
              throw new DOMException('Blocked', 'SecurityError');
            },
          };
          Object.defineProperty(window, 'localStorage', refuse);
          Object.defineProperty(window, 'sessionStorage', refuse);
          Object.defineProperty(navigator, 'clipboard', { value: undefined });
        });
      }
      const game = new Game(page);
      await page.goto(pathToFileURL(FILE).href);
      await expect(game.startButton).toBeVisible({ timeout: 15_000 });
      await page.keyboard.press('Enter');
      for (let round = 0; round < 7; round++) {
        await game.running();
        if (round === 3 && !blocked) {
          await page.reload();
          await game.running();
        }
        const answer = realAnswer(await game.prompt.innerText(), 'darkpool');
        await game.say(answer);
        await game.expectVerdict('Dark Pool', answer, 850);
        await game.advance();
      }
      await expect(game.complete).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Arbitrageur' })).toBeVisible();
      await page
        .getByRole('button', { name: /^View all answers/ })
        .first()
        .click();
      await expect(page.getByRole('dialog').getByRole('table')).toContainText(/yours/i);
      await page.keyboard.press('Escape');
      if (blocked) {
        await page.getByRole('button', { name: 'Copy result' }).click();
        await expect(page.getByLabel('Copy this:')).toHaveValue(
          /^QUANTILLION No\. \d+\n\$5,950 profit · Arbitrageur\n▇{7}$/,
        );
      } else {
        await page.reload();
        await expect(game.complete).toBeVisible();
      }
      expect(remote).toEqual([]);
      expect(problems.unexpected()).toEqual([]);
    },
  );
}
