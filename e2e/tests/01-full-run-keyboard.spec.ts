import type { Page } from '@playwright/test';
import { FIXTURES, promptAt, TIERS, usd } from '../helpers/content';
import { isClose, recordRequests } from '../helpers/game';
import { PINNED_SHEET } from '../helpers/server';
import { expect, REAL_TIME, test } from '../helpers/test';

// Real timers throughout. The countdown alone is longer than the game's 3 s (12d checks that figure), so that a slow
// machine can still type before the clock starts.
test.use({ serverOptions: { ...REAL_TIME, countdownMs: 8_000 }, contextOptions: { reducedMotion: 'no-preference' } });

interface Seen {
  at: number;
  countdown: boolean;
  verdict: boolean;
  texts: string[];
}

/** Notes, inside the page, what was on screen and when: a message that stands for a second cannot be missed. */
const watch = (page: Page) =>
  page.evaluate(() => {
    const seen: Seen[] = [];
    Object.assign(window, { seen });
    setInterval(() => {
      const clock = [...document.querySelectorAll('span')].filter((e) => !e.children.length);
      seen.push({
        at: performance.now(),
        // biome-ignore lint/performance/useDomNodeTextContent: only what is visible counts.
        countdown: /clock starts in/i.test(document.body.innerText),
        verdict: !!document.querySelector('.rv-name'),
        texts: [
          ...[...document.querySelectorAll('[role=status]')].map((e) => e.textContent ?? ''),
          ...clock.map((e) => e.textContent ?? '').filter((t) => /^\d+ s$/.test(t)),
        ],
      });
    }, 100);
  });

// The one test at full length: real countdowns, one prompt left to run its whole 25 seconds, all animations.
test('1. a full daily run with nothing but the keyboard, in real time', async ({ page, game, context }) => {
  test.setTimeout(300_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const { keyboard } = page;
  const requests = recordRequests(page);
  await game.openLanding();
  await expect(page.getByRole('heading', { name: 'Name the answer nobody else names.' })).toBeVisible();
  await expect(page.getByText(`Sheet No. ${PINNED_SHEET}`).first()).toBeVisible();
  await expect(game.startButton).toBeFocused();
  await keyboard.press('Enter');

  const answers = ['Red', null, 'monte paschi', 'Zeta', 'Hafnium', 'Dragon fruit', 'Seine'] as const;
  const tiers = ['consensus', 'none', 'fattail', 'edge', 'darkpool', 'crowded', 'offindex'] as const;
  let total = 0;
  for (const [round, answer] of answers.entries()) {
    await expect(game.prompt).toHaveText(promptAt(round).text);
    // Everything can be read, and typed into, before the clock starts.
    await expect(page.getByText(/clock starts in/i)).toBeVisible();
    await expect(game.input).toBeFocused();
    if (answer) await keyboard.type(answer);
    if (round === 0) {
      await keyboard.press('Enter');
      await expect(game.input).toHaveValue('Red');
      expect(requests.filter((r) => r.url().endsWith('/answer'))).toHaveLength(0);
    }
    if (!answer) await watch(page);
    await expect(page.getByText(/clock starts in/i)).toBeHidden();
    if (answer) await keyboard.press('Enter');
    else {
      await expect(game.verdict).toBeVisible({ timeout: 60_000 });
      // The watcher looks every 100 ms, so it may see the verdict a moment later than this test does.
      await page.waitForFunction(() => (window as unknown as { seen: Seen[] }).seen.some((s) => s.verdict));
      const seen = await page.evaluate(() => (window as unknown as { seen: Seen[] }).seen);
      for (const text of ['12 s', '10 seconds', '5 seconds'])
        expect(
          seen.some((s) => s.texts.some((t) => t.includes(text))),
          `"${text}" was shown`,
        ).toBe(true);
      // Measured by the page's own clock, from the end of the countdown to the verdict.
      const lasted = seen.find((s) => s.verdict)!.at - seen.filter((s) => s.countdown).at(-1)!.at;
      expect(lasted).toBeGreaterThan(24_000);
      expect(lasted).toBeLessThan(27_500);
      expect(requests.filter(isClose)).toHaveLength(1);
      await expect(page.getByText('The clock closed before an answer landed.', { exact: true })).toBeVisible();
    }

    const tier = TIERS[tiers[round]!];
    total += tier.profit;
    await expect(game.verdict.getByRole('heading', { name: tier.name })).toBeVisible();
    const plus = tier.profit ? `Plus ${tier.profit.toLocaleString('en-US')} dollars. ` : '';
    await expect(game.status(`${tier.name}. `)).toContainText(`${plus}Total ${total.toLocaleString('en-US')} dollars.`);
    if (round === 2) {
      await expect(page.getByText('“monte paschi” counts as Monte dei Paschi di Siena.')).toBeVisible();
      await expect(page.getByText(/^Founded in 1472 in Siena/)).toBeVisible();
    }
    const next = round < 6 ? game.nextButton : game.resultsButton;
    await expect(next).toBeFocused();
    // It never moves on by itself. The drawing takes at most 2.8 s.
    if (round === 0) await page.waitForTimeout(3_500);
    await expect(game.verdict).toBeVisible();
    await game.advance();
  }

  await expect(game.complete).toHaveText(new RegExp(`Sheet No\\. ${PINNED_SHEET} · Complete`, 'i'));
  await expect(game.complete).toBeFocused();
  expect(total).toBe(3_000);
  await expect(page.getByRole('heading', { name: 'Contrarian' })).toBeVisible();
  await expect(page.getByText('You rarely took the easy answer.')).toBeVisible();
  await expect(page.getByText('out of $7,000')).toBeVisible();
  await expect(page.getByText(/of \d+ players today/)).toHaveCount(0);

  const rows = page.getByRole('table').getByRole('row');
  await expect(rows).toHaveCount(8);
  for (const [round, tier] of tiers.entries()) {
    const row = rows.nth(round + 1);
    await expect(row).toContainText(TIERS[tier].name);
    await expect(row).toContainText(usd(TIERS[tier].profit));
    if (tier !== 'none') await expect(row).toContainText(FIXTURES[round]![tier]);
  }

  await keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Copy result' })).toBeFocused();
  await keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  const origin = new URL(page.url()).origin;
  expect((await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r\n', '\n')).toBe(
    `QUANTILLION No. ${PINNED_SHEET}\n$3,000 profit · Contrarian\n▁·█▅▇▂▃\n${origin}`,
  );
  await expect(page.getByRole('button', { name: 'Copy result' })).toBeVisible();
});
