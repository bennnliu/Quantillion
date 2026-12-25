// npm run standalone:verify — plays the built file from file:// and inside a sandboxed iframe. Needs `npm run standalone`.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The dev container ships its Chromium here. CI and other machines use the default.
if (!process.env.CI && !process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync('/opt/pw-browsers'))
  process.env.PLAYWRIGHT_BROWSERS_PATH = '/opt/pw-browsers';
const { chromium } = await import('playwright');

const file = fileURLToPath(new URL('../dist/quantillion.html', import.meta.url));
const bundle = JSON.parse(readFileSync(new URL('../../../packages/content/dist/bundle.json', import.meta.url), 'utf8'));
const work = mkdtempSync(join(tmpdir(), 'q-standalone-'));
const shots = process.env.SHOTS ?? join(work, 'shots');
mkdirSync(shots, { recursive: true });
const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};
// An artifact may hold 16 MB.
assert(statSync(file).size < 14 * 1024 * 1024, 'file is 14 MB or more');

const browser = await chromium.launch();

async function open({ sandboxed, viewport = { width: 1280, height: 800 } }) {
  const context = await browser.newContext({ viewport });
  // The file reads the device's clock: a run at midnight in New York would otherwise change sheets.
  await context.clock.install({ time: new Date('2027-01-15T17:00:00Z') });
  const problems = [];
  const page = await context.newPage();
  // Chromium's own notes that a sandboxed frame refused focus or the clipboard: the refusals under test.
  const expected = sandboxed
    ? /^Permissions policy violation: (focus-without-user-activation|The Clipboard API)/
    : /(?!)/;
  page.on('console', (m) => {
    if (['error', 'warning'].includes(m.type()) && !expected.test(m.text())) problems.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  context.on('request', (r) => {
    const url = r.url();
    if (!url.startsWith('file:') && !url.startsWith('data:') && !url.startsWith('blob:'))
      problems.push(`request: ${url}`);
  });
  if (!sandboxed) {
    await page.goto(pathToFileURL(file).href);
    return { context, page, problems, app: page };
  }
  const parent = join(work, 'frame.html');
  writeFileSync(
    parent,
    `<!doctype html><body style="margin:0"><iframe sandbox="allow-scripts" src="${pathToFileURL(file).href}" style="border:0;width:100vw;height:100vh"></iframe>`,
  );
  await page.goto(pathToFileURL(parent).href);
  const handle = await page.waitForSelector('iframe');
  return { context, page, problems, app: await handle.contentFrame() };
}

const input = (app) => app.locator('input.q-strip__input');

async function currentPrompt(app) {
  const text = await app.locator('body').innerText();
  const flat = text.replace(/\s+/g, ' ');
  const prompt = bundle.prompts.find((p) => flat.includes(p.text));
  assert(prompt, `no prompt found on screen: ${flat.slice(0, 300)}`);
  return prompt;
}

/** Waits for the clock to run, answers, and waits for the reveal. */
async function playRound(ctx, n, { byClick = false } = {}) {
  const { app, page } = ctx;
  await app.locator('form.q-strip[data-mode="live"]').waitFor({ timeout: 15_000 });
  const prompt = await currentPrompt(app);
  const answer = prompt.answers[n % prompt.answers.length].display;
  await input(app).fill(answer);
  if (byClick) await app.getByRole('button', { name: 'Submit answer' }).click();
  else await input(app).press('Enter');
  await app.locator('form.q-strip[data-mode="live"]').waitFor({ state: 'detached', timeout: 10_000 });
  return { prompt, answer, page };
}

async function advance({ app, page }) {
  // First Enter finishes the reveal, the next opens the next prompt or the results (400 ms guard).
  for (let i = 0; i < 4; i++) {
    await page.waitForTimeout(600);
    const moved = await app.locator('form.q-strip[data-mode="live"], .results__actions').count();
    const counting = /CLOCK STARTS IN/i.test(await app.locator('body').innerText());
    if (moved || counting) return;
    await page.keyboard.press('Enter');
  }
}

async function fullRun(name, sandboxed, { reload = false } = {}) {
  const ctx = await open({ sandboxed });
  const { app, page, problems } = ctx;
  await app.getByRole('button', { name: /Break ground/i }).waitFor();
  await page.screenshot({ path: join(shots, `${name}-landing.png`) });
  await app.getByRole('button', { name: /Break ground/i }).click();
  for (let n = 0; n < 7; n++) {
    const { answer } = await playRound(ctx, n, { byClick: n === 1 });
    if (n === 0) {
      await page.waitForTimeout(2500);
      await page.screenshot({ path: join(shots, `${name}-reveal.png`) });
    }
    console.log(`${name}: round ${n + 1} answered "${answer}"`);
    if (reload && n === 2) {
      await page.reload();
      await app.locator('body').getByText(/./).first().waitFor();
      await page.waitForTimeout(800);
      await page.screenshot({ path: join(shots, `${name}-resumed.png`) });
      console.log(
        `${name}: after reload: ${(await app.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 200)}`,
      );
      const start = app.getByRole('button', { name: /Break ground|Resume|Next|Continue/i }).first();
      await start.click();
      continue;
    }
    await advance(ctx);
  }
  await app.locator('.results__actions').waitFor({ timeout: 20_000 });
  await page.waitForTimeout(3000);
  await page.screenshot({ path: join(shots, `${name}-results.png`) });
  await app.getByRole('button', { name: /Copy result/i }).click();
  await page.waitForTimeout(300);
  const copied = (await app.locator('.results__fallback').count()) ? 'fallback box' : 'clipboard';
  console.log(`${name}: copy -> ${copied}`);
  if (reload) {
    await page.reload();
    await app.locator('.results__actions').waitFor({ timeout: 10_000 });
    console.log(`${name}: results survive a reload`);
  }
  await app.getByRole('button', { name: /practice sheet/i }).click();
  await playRound(ctx, 1);
  console.log(`${name}: practice round answered`);
  assert(problems.length === 0, `${name}:\n${problems.join('\n')}`);
  await ctx.context.close();
}

/** A reload in the middle of a running clock resumes the same prompt. */
async function midRound() {
  const ctx = await open({ sandboxed: false, viewport: { width: 390, height: 780 } });
  const { app, page, problems } = ctx;
  await app.getByRole('button', { name: /Break ground/i }).click();
  await app.locator('form.q-strip[data-mode="live"]').waitFor({ timeout: 15_000 });
  const before = (await currentPrompt(app)).id;
  await page.reload();
  await app.locator('form.q-strip[data-mode="live"]').waitFor({ timeout: 10_000 });
  assert((await currentPrompt(app)).id === before, 'reload changed the prompt');
  console.log('mid-round reload: resumed the running prompt');
  await playRound(ctx, 0);
  assert(problems.length === 0, `mid-round:\n${problems.join('\n')}`);
  await ctx.context.close();
}

try {
  await fullRun('file', false, { reload: true });
  await midRound();
  await fullRun('sandbox', true);
  console.log(`PASS. Screenshots in ${shots}`);
} finally {
  await browser.close();
}
