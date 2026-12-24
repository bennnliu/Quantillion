import { FIXTURES, promptAt, TIERS, usd } from '../helpers/content';
import { isClose, recordRequests } from '../helpers/game';
import { PINNED_SHEET } from '../helpers/server';
import { expect, REAL_TIME, test } from '../helpers/test';

test.use({ serverOptions: REAL_TIME, contextOptions: { reducedMotion: 'no-preference' } });

// The one test at full length: real countdowns, one prompt left to run its whole 25 seconds, all animations.
test('1. a full daily run with nothing but the keyboard, in real time', async ({ page, game, context }) => {
  test.setTimeout(150_000);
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
    await expect(page.getByText(/clock starts in/i)).toBeHidden();
    const opened = Date.now();
    if (answer) await keyboard.press('Enter');
    else {
      await expect(page.getByText('12 s', { exact: true })).toBeVisible({ timeout: 15_000 });
      await expect(game.status('10 seconds')).toHaveCount(1);
      await expect(game.status('5 seconds')).toHaveCount(1);
      await expect(game.verdict).toBeVisible({ timeout: 15_000 });
      const lasted = Date.now() - opened;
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
