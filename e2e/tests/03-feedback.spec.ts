import { recordRequests } from '../helpers/game';
import { expect, test } from '../helpers/test';

const selection = (el: HTMLInputElement | SVGElement | HTMLElement) => {
  const { value, selectionStart, selectionEnd } = el as HTMLInputElement;
  return { value, from: selectionStart, to: selectionEnd };
};

test('3a. unknown: the text stays, selected, and typing replaces it', async ({ page, game }) => {
  await game.begin();
  await game.say('zebra stripes');
  await expect(game.status('“zebra stripes” is not on this sheet. Try another.')).toBeVisible();
  await expect(game.input).toBeFocused();
  expect(await game.input.evaluate(selection)).toEqual({ value: 'zebra stripes', from: 0, to: 13 });
  await page.keyboard.type('Teal');
  await expect(game.input).toHaveValue('Teal');
  await page.keyboard.press('Enter');
  await game.expectVerdict('Crowded Trade', 'Teal', 15);
});

test('3b. close: only the spelling is questioned, nothing is revealed', async ({ page, game }) => {
  await game.begin();
  await game.say('Smaragdin');
  await expect(game.status('Close. Check the spelling of “Smaragdin”.')).toBeVisible();
  await expect(page.getByText('Smaragdine')).toHaveCount(0);
  expect(await game.input.evaluate(selection)).toEqual({ value: 'Smaragdin', from: 9, to: 9 });
  await page.keyboard.type('e');
  await page.keyboard.press('Enter');
  await game.expectVerdict('Fat Tail', 'Smaragdine', 100);
});

test('3c. suggestion: Enter confirms', async ({ page, game }) => {
  await game.begin();
  await game.say('Purpel');
  await expect(game.status('Did you mean Purple? Press Enter to confirm, or keep typing.')).toBeVisible();
  await expect(game.input).toHaveValue('Purpel');
  await expect(page.getByRole('button', { name: 'Confirm' })).toBeVisible();
  await page.keyboard.press('Enter');
  await game.expectVerdict('Off-Index', 'Purple', 30);
});

test('3d. suggestion: an edit cancels it', async ({ page, game }) => {
  await game.begin();
  await game.say('Purpel');
  const confirm = page.getByRole('button', { name: 'Confirm' });
  await expect(confirm).toBeVisible();
  await page.keyboard.press('End');
  await page.keyboard.type('x');
  await expect(confirm).toBeHidden();
  await expect(game.input).toHaveValue('Purpelx');
  await game.say('Blue');
  await game.expectVerdict('Consensus', 'Blue', 10);
});

test('3e. suggestion: Esc dismisses it, the Confirm button accepts it', async ({ page, game }) => {
  await game.begin();
  await game.say('Purpel');
  const confirm = page.getByRole('button', { name: 'Confirm' });
  await expect(confirm).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(confirm).toBeHidden();
  await expect(game.input).toBeFocused();
  await expect(game.input).toHaveValue('Purpel');
  await game.say('Magneta');
  await expect(game.status('Did you mean Magenta?')).toBeVisible();
  // One Tab: the box's own key is not in the way.
  await page.keyboard.press('Tab');
  await expect(confirm).toBeFocused();
  await confirm.click();
  await game.expectVerdict('Edge', 'Magenta', 60);
});

test('3f. ambiguous: a chip picks the answer', async ({ page, game }) => {
  await game.seed(['Red', 'Python']);
  await game.open();
  await expect(game.nextButton).toBeFocused();
  await game.advance();
  await game.running(2);
  await game.say('Morgan');
  await expect(game.status('“Morgan” could be JPMorgan Chase or Morgan Stanley. Type the one you mean.')).toBeVisible();
  expect(await game.input.evaluate(selection)).toEqual({ value: 'Morgan', from: 0, to: 6 });
  await page.getByRole('button', { name: 'Morgan Stanley' }).click();
  await game.expectVerdict('Consensus', 'Morgan Stanley', 10);
});

test('3g. locked after 40 attempts, also after a reload', async ({ page, game }) => {
  await game.begin();
  await game.wasteAttempts(40);
  await game.say('Red');
  const locked = game.status('That is the order limit for this prompt. The clock is still running.');
  await expect(locked).toBeVisible();
  await expect(game.input).not.toBeEditable();
  await expect(game.verdict).toBeHidden();
  await page.reload();
  await expect(locked).toBeVisible();
  await expect(game.input).not.toBeEditable();
});

test('3h. a pending suggestion can be confirmed after the 40th attempt', async ({ page, game }) => {
  await game.begin();
  await game.wasteAttempts(39);
  await game.say('Purpel');
  await expect(page.getByRole('button', { name: 'Confirm' })).toBeVisible();
  await page.keyboard.press('Enter');
  await game.expectVerdict('Off-Index', 'Purple', 30);
});

test('3i. an empty box sends nothing; 60 characters is the limit', async ({ page, game }) => {
  await game.begin();
  const requests = recordRequests(page);
  await page.keyboard.press('Enter');
  await page.keyboard.type('   ');
  await page.keyboard.press('Enter');
  await game.input.selectText();
  await page.keyboard.type('w'.repeat(70));
  await expect(game.input).toHaveValue('w'.repeat(60));
  expect(requests).toHaveLength(0);
  await page.keyboard.press('Enter');
  // The message shows the start of it: a long quote must not push the words away.
  await expect(game.status(`“${'w'.repeat(31)}…” is not on this sheet. Try another.`)).toBeVisible();
  // Markup is text.
  await game.say('<b>red</b>&amp;');
  await expect(game.status('“<b>red</b>&amp;” is not on this sheet.')).toBeVisible();
});

test('3j. "Checking…" appears only after 400 ms, and one request is out at a time', async ({ page, game }) => {
  await game.begin();
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/answer', async (route) => {
    await held;
    await route.continue();
  });
  const requests = recordRequests(page);
  const checking = game.status('Checking…');
  await game.say('Red');
  expect(await checking.count()).toBe(0);
  await expect(checking).toBeVisible();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  expect(requests).toHaveLength(1);
  release();
  await game.expectVerdict('Consensus', 'Red', 10);
  expect(requests).toHaveLength(1);
});
