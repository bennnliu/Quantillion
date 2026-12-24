import { realAnswer, TIERS, type Tier } from '../helpers/content';
import type { Game } from '../helpers/game';
import { expect, REAL_CONTENT, test } from '../helpers/test';

// The real question bank: practice needs more than one prompt per slot.
test.use({ serverOptions: REAL_CONTENT });

const TIER_BY_ROUND: Tier[] = ['darkpool', 'consensus', 'edge', 'fattail', 'offindex', 'crowded', 'darkpool'];

/** Plays from an open first round to the results. Returns the prompts. */
async function playSheet(game: Game): Promise<string[]> {
  const prompts: string[] = [];
  for (const tier of TIER_BY_ROUND) {
    await game.running();
    const prompt = await game.prompt.innerText();
    expect(prompts).not.toContain(prompt);
    prompts.push(prompt);
    const answer = realAnswer(prompt, tier);
    await game.say(answer);
    await game.expectVerdict(TIERS[tier].name, answer, TIERS[tier].profit);
    await game.advance();
  }
  await expect(game.complete).toBeVisible();
  return prompts;
}

test('6. already played, then two different practice sheets', async ({ page, game, context }) => {
  test.setTimeout(300_000);
  await game.openLanding();
  await page.keyboard.press('Enter');
  const daily = await playSheet(game);
  const note = page.getByText(/^You have finished today[’']s sheet\.$/);
  await expect(note).toBeHidden();
  await page.close();

  const again = await context.newPage();
  const visit = new (game.constructor as typeof Game)(again);
  await visit.open();
  await expect(visit.complete).toBeVisible();
  await expect(again.getByText(/^You have finished today[’']s sheet\.$/)).toBeVisible();
  await expect(again.getByText(/Next sheet in \d\d:\d\d:\d\d/)).toBeVisible();
  const { daily: before } = await visit.session();

  await again.getByRole('button', { name: 'Play a practice sheet' }).click();
  await expect(again.getByText('Practice sheet', { exact: true }).first()).toBeVisible();
  const first = await playSheet(visit);
  expect(first.filter((p) => daily.includes(p))).toEqual([]);
  await expect(visit.complete).toHaveText(/Practice sheet · Complete/i);
  await expect(again.getByText(/^Practice sheets do not count toward today[’']s result\.$/)).toBeVisible();

  await expect(visit.complete).toBeFocused();
  await again.waitForTimeout(450);
  await again.keyboard.press('Enter');
  await visit.running();
  const second = await playSheet(visit);
  expect(second.filter((p) => first.includes(p) || daily.includes(p))).toEqual([]);

  await again.getByRole('button', { name: /Back to today[’']s result/ }).click();
  await expect(visit.complete).toHaveText(/Sheet No\. 23 · Complete/i);
  await expect(again.getByRole('table')).toContainText(realAnswer(daily[0]!, 'darkpool'));
  expect((await visit.session()).daily).toMatchObject({ total: before!.total, runId: before!.runId });
});

test('6b. all answers: search, tier filters, paging, focus', async ({ page, game }) => {
  await game.openLanding();
  await page.keyboard.press('Enter');
  await playSheet(game);
  // Round 2 of Sheet No. 23: 500 answers.
  const opener = page.getByRole('button', { name: /^View all answers/ }).nth(1);
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Name a company in the S&P 500.' });
  await expect(dialog).toContainText(/\d+ accepted answers · Answer list closed/);
  const search = dialog.getByRole('searchbox', { name: 'Search answers' });
  await expect(search).toBeFocused();
  const rows = dialog.getByRole('row');
  await expect(rows).toHaveCount(101);
  await expect(rows.nth(1)).toContainText(/yours/i);
  await dialog.getByRole('button', { name: 'Show 100 more' }).click();
  await expect(rows).toHaveCount(201);

  const jackpot = realAnswer('Name a company in the S&P 500.', 'fattail');
  await page.getByRole('button', { name: /^Fat Tail/ }).click();
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toContainText(jackpot);
  await dialog.getByRole('button', { name: /^ALL/ }).click();
  await search.fill('zzzz');
  await expect(dialog.getByText('No answer matches “zzzz”.')).toBeVisible();
  await search.fill(jackpot.toUpperCase());
  await expect(rows.nth(1)).toContainText(jackpot);
  await page.keyboard.press('Escape');
  if (await dialog.isVisible()) await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});
