// Captures every screen of the real game for gate G2 into artifacts/screens/run/<viewport>/.
// Needs `npm run build`. Starts its own server on port 8098 (SHOTS_PORT overrides) with the real question bank.
// Arguments filter by "<viewport>/<name>": node scripts/screens-shots.mjs 390x844 results
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (!process.env.CI && !process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync('/opt/pw-browsers'))
  process.env.PLAYWRIGHT_BROWSERS_PATH = '/opt/pw-browsers';
const { chromium } = await import('playwright');

const root = fileURLToPath(new URL('..', import.meta.url));
const out = path.join(root, 'artifacts/screens/run');
const only = process.argv.slice(2);
const port = Number(process.env.SHOTS_PORT) || 8098;
const url = `http://127.0.0.1:${port}`;
const HEADERS = { 'x-quantillion': '1' };
/** Noon in New York on a fixed day, so that two runs can be compared. */
const NOW = Date.parse('2027-01-15T17:00:00Z');

/** keyboard: the phone with its keyboard open. Only a round is ever seen like that. */
const VIEWPORTS = [
  { name: '1440x900', width: 1440, height: 900 },
  { name: '1280x720', width: 1280, height: 720 },
  { name: '768x1024', width: 768, height: 1024 },
  { name: '390x844', width: 390, height: 844, phone: true },
  { name: '390x430', width: 390, height: 430, phone: true, keyboard: true },
  { name: '320x568', width: 320, height: 568, phone: true },
];
/** One tier per round, so that a run shows them all. */
const TIERS = ['offindex', 'none', 'consensus', 'edge', 'crowded', 'darkpool', 'fattail'];

for (const file of ['apps/web/dist/index.html', 'packages/content/dist/bundle.json']) {
  if (existsSync(path.join(root, file))) continue;
  console.error(`Missing ${file}. Run "npm run build" first.`);
  process.exit(1);
}
const { prompts } = JSON.parse(await readFile(path.join(root, 'packages/content/dist/bundle.json'), 'utf8'));

const server = spawn(process.execPath, ['--import', 'tsx', 'apps/api/src/entry/node.ts'], {
  cwd: root,
  stdio: ['ignore', 'pipe', 'inherit'],
  env: {
    ...process.env,
    PORT: String(port),
    NODE_ENV: 'test',
    Q_TABLE: '',
    Q_SECRET_ARN: '',
    Q_FIXTURES: '0',
    Q_SECURE_COOKIE: 'false',
    Q_TEST_HOOKS: '1',
  },
});
await new Promise((resolve, reject) => {
  server.stdout.on('data', (chunk) => {
    if (String(chunk).includes('Quantillion is running at')) resolve();
    else if (String(chunk).includes('startup_failed')) console.error(String(chunk));
  });
  server.once('exit', (code) => reject(new Error(`The server stopped with code ${code}.`)));
});

const browser = await chromium.launch();
let failed = 0;
let taken = 0;
try {
  await fetch(`${url}/api/__test/clock`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ offsetMs: NOW - Date.now() }),
  });
  const samples = await findSamples();
  // Three at a time: more would make the clock in the pictures jump.
  const jobs = VIEWPORTS.flatMap((v) => [() => playRun(v, samples), () => trouble(v)]).concat(() =>
    towerFrames(VIEWPORTS[0]),
  );
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      for (let job = jobs.shift(); job; job = jobs.shift()) {
        try {
          await job();
        } catch (error) {
          failed++;
          console.error(error);
        }
      }
    }),
  );
} finally {
  await browser.close();
  server.removeAllListeners('exit');
  server.kill('SIGKILL');
}
console.log(`${taken} pictures in ${path.relative(root, out)}`);
process.exit(failed ? 1 : 0);

/* ---------- Pieces ---------- */

function answerFor(promptText, tier) {
  return prompts.find((p) => p.text === promptText).answers.find((a) => a.tier === tier).display;
}

/** A guest with a page, a camera and direct access to the API. */
async function guest(viewport, { motion = false } = {}) {
  const context = await browser.newContext({
    baseURL: url,
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: viewport.phone ? 2 : 1,
    isMobile: Boolean(viewport.phone),
    hasTouch: Boolean(viewport.phone),
    reducedMotion: motion ? 'no-preference' : 'reduce',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(40_000);
  page.on('pageerror', (error) => {
    failed++;
    console.error(viewport.name, error.message);
  });
  const call = async (route, data) => {
    const res = data
      ? await context.request.post(`/api${route}`, { headers: HEADERS, data })
      : await context.request.get(`/api${route}`, { headers: HEADERS });
    if (!res.ok()) throw new Error(`${route}: ${res.status()}`);
    return res.json();
  };
  let n = 0;
  const shot = async (name, { fullPage = false, settle = 350 } = {}) => {
    const id = `${String(++n).padStart(2, '0')}-${name}`;
    if (only.length && !only.every((word) => `${viewport.name}/${id}`.includes(word))) return;
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(settle);
    await mkdir(path.join(out, viewport.name), { recursive: true });
    await page.screenshot({ path: path.join(out, viewport.name, `${id}.png`), fullPage });
    taken++;
    console.log(`${viewport.name}/${id}`);
  };
  return { context, page, call, shot, attempt: () => `shot-${Date.now()}-${Math.random().toString(36).slice(2)}` };
}

function start(page) {
  return page.getByRole('button', { name: /break ground/i });
}
function verdict(page) {
  return page.getByRole('region', { name: 'Result', exact: true });
}
/** The submit key, once the clock runs. */
function live(page) {
  return page.getByRole('button', { name: /submit answer/i, disabled: false });
}

/** Finds what to type for a suggestion, a near miss of the jackpot and a choice, in the first rounds that have one. */
async function findSamples() {
  const { context, call, attempt } = await guest(VIEWPORTS[0]);
  const samples = {};
  await call('/session');
  let run = await call('/runs', { mode: 'daily' });
  for (let round = 0; round < 7; round++) {
    // Round 2 shows the clock running out.
    const wanted = round === 1 ? [] : ['suggest', 'close', 'ambiguous'].filter((kind) => !samples[kind]);
    const base = `/runs/${run.runId}/rounds/${round}`;
    run = await call(`${base}/start`, {});
    const prompt = prompts.find((p) => p.text === run.rounds[round].prompt.text);
    const typos = (tier) =>
      prompt.answers
        .filter((a) => a.tier === tier && /^[A-Za-z ]{7,18}$/.test(a.display))
        .map((a) => a.display.slice(0, -2) + a.display.slice(-1));
    const tries = {
      suggest: [...typos('consensus'), ...typos('offindex'), ...typos('edge')].slice(0, 12),
      close: typos('fattail'),
      ambiguous: prompt.ambiguous.map((a) => a.text),
    };
    for (const kind of wanted) {
      for (const text of tries[kind]) {
        const res = await call(`${base}/answer`, { text, attemptId: attempt() });
        if (res.status === 'accepted') break;
        if (res.status === kind) {
          samples[kind] = { round, text };
          break;
        }
      }
    }
    run = (await call('/session')).daily;
    if (run.current) {
      const text = answerFor(prompt.text, 'consensus');
      ({ run } = await call(`${base}/answer`, { text, attemptId: attempt() }));
    }
  }
  await context.close();
  for (const kind of ['suggest', 'close', 'ambiguous']) if (!samples[kind]) console.warn(`No "${kind}" on this sheet.`);
  return samples;
}

/** Landing, help, a whole run with every state of a round, results, all answers and practice. */
async function playRun(viewport, samples) {
  const { context, page, call, shot, attempt } = await guest(viewport);
  const input = page.getByRole('textbox', { name: /^Name / });
  const type = async (text) => {
    await input.fill(text);
    await page.keyboard.press('Enter');
  };
  const big = !viewport.keyboard;

  await page.goto('/');
  await start(page).waitFor();
  if (big) {
    await shot('landing', { settle: 900 });
    await page.getByRole('button', { name: 'How it works' }).first().click();
    await page.getByRole('dialog').waitFor();
    await shot('help');
    await page.keyboard.press('Escape');
  }
  await start(page).click();
  await page.getByText(/clock starts in/i).waitFor();
  await shot('countdown', { settle: 200 });

  for (const [round, tier] of TIERS.entries()) {
    await live(page).waitFor();
    const text = await input.getAttribute('aria-label');
    if (round === 0) {
      await shot('round-empty');
      await input.fill('Teapot');
      await shot('round-typing', { settle: 100 });
      await page.keyboard.press('Enter');
      await page.getByText('is not on this sheet.').waitFor();
      await shot('unknown');
    }
    for (const kind of ['close', 'ambiguous', 'suggest']) {
      if (samples[kind]?.round !== round) continue;
      await type(samples[kind].text);
      const seen = { close: /^Close\. Check/, ambiguous: /could be/, suggest: /did you mean/i }[kind];
      await page.getByText(seen).first().waitFor({ state: 'attached' });
      await shot(kind);
    }
    if (round === 1) {
      await page.getByText(/^5 s$/).waitFor();
      await input.fill('Teapot');
      await shot('round-last-seconds', { settle: 0 });
      const { daily } = await call('/session');
      const route = `/runs/${daily.runId}/rounds/${round}/answer`;
      for (let i = 0; i < 40; i++) await call(route, { text: `teapot ${i}`, attemptId: attempt() });
      await page.route('**/close', async (r) => {
        await new Promise((resolve) => setTimeout(resolve, 1_500));
        await r.continue();
      });
      await page.keyboard.press('Enter');
      await page.getByText('That is the order limit for this prompt.').waitFor();
      await shot('locked', { settle: 0 });
      await page.getByText('Clock closed. Settling…').waitFor();
      await shot('closing', { settle: 0 });
    } else {
      await type(answerFor(text, tier));
    }
    await verdict(page).waitFor();
    if (big) await shot(`verdict-${tier}`, { settle: 700 });
    const gone = () => verdict(page).waitFor({ state: 'hidden', timeout: 600 });
    await page.waitForTimeout(450);
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Enter');
      if (
        await gone().then(
          () => true,
          () => false,
        )
      )
        break;
    }
  }

  if (big) {
    await page.getByRole('heading', { level: 1, name: /complete$/i }).waitFor();
    await shot('results', { settle: 900 });
    await shot('results-full-page', { fullPage: true });
    await page
      .getByRole('button', { name: /^View all answers/ })
      .last()
      .click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('table').waitFor();
    await shot('answers');
    await dialog.getByRole('button', { name: /^Fat Tail/ }).click();
    await shot('answers-fat-tail');
    await dialog.getByRole('button', { name: /^ALL/ }).click();
    await dialog.getByRole('searchbox').fill('teapot');
    await shot('answers-no-match');
    await page.keyboard.press('Escape');
    if (await dialog.isVisible()) await page.keyboard.press('Escape');
    await page.reload();
    await page.getByText(/^You have filled today/).waitFor();
    await shot('already-played', { settle: 900 });
    await page.getByRole('button', { name: 'Play a practice sheet' }).click();
    await live(page).waitFor();
    await shot('practice-round');
    const { practice } = await call('/session');
    for (let round = 0; round < 7; round++) {
      const base = `/runs/${practice.runId}/rounds/${round}`;
      const run = await call(`${base}/start`, {});
      // Six from code and the last one by hand, or a reload would show the daily result.
      if (round === 6) break;
      const text = answerFor(run.rounds[round].prompt.text, 'consensus');
      await call(`${base}/answer`, { text, attemptId: attempt() });
    }
    await page.reload();
    await live(page).waitFor();
    await type(answerFor(await input.getAttribute('aria-label'), 'fattail'));
    await verdict(page).waitFor();
    for (let i = 0; i < 8 && (await verdict(page).isVisible()); i++) {
      await page.waitForTimeout(450);
      if (await verdict(page).isVisible()) await page.keyboard.press('Enter');
    }
    await page.getByRole('heading', { level: 1, name: /complete$/i }).waitFor();
    await shot('practice-results', { settle: 900 });
  }
  await context.close();
}

/** What the player sees when the network or the server lets them down. */
async function trouble(viewport) {
  const small = { ...viewport, name: `${viewport.name}/trouble` };
  const { context, page, shot } = await guest(small);
  const input = page.getByRole('textbox', { name: /^Name / });
  if (!viewport.keyboard) {
    await page.route('**/api/session', (route) => route.abort());
    await page.goto('/');
    await page.getByRole('button', { name: 'Retry' }).waitFor();
    await shot('first-load-failed');
    await page.unroute('**/api/session');
  }
  await page.goto('/');
  await start(page).waitFor();
  if (!viewport.keyboard) {
    await page.route('**/api/runs', (route) => route.fulfill({ status: 500, json: {} }));
    await start(page).click();
    await page.getByRole('alert').waitFor();
    await shot('start-failed');
    await page.unroute('**/api/runs');
  }
  await start(page).click();
  await live(page).waitFor();
  await page.route('**/answer', (route) => route.fulfill({ status: 429, json: {} }), { times: 1 });
  await input.fill('Teapot');
  await page.keyboard.press('Enter');
  await page.getByText('Too many requests.').waitFor();
  await shot('too-many-requests');
  await page.route('**/answer', (route) => route.abort());
  await page.keyboard.press('Enter');
  await page.getByText('Connection lost. Retrying…').waitFor();
  await shot('retrying', { settle: 100 });
  await context.setOffline(true);
  await page.getByText('You are offline.').waitFor();
  await shot('offline');
  await page.getByText('Connection lost. Your sheet is saved on the server.').waitFor();
  await shot('connection-lost');
  await context.close();
}

/** The tallest tower while it goes up. */
async function towerFrames(viewport) {
  const { context, page, call, shot } = await guest({ ...viewport, name: `${viewport.name}/tower` }, { motion: true });
  await page.goto('/');
  await start(page).waitFor();
  await start(page).click();
  await live(page).waitFor();
  const { daily } = await call('/session');
  await page.keyboard.type(answerFor(daily.rounds[0].prompt.text, 'fattail'));
  await page.keyboard.press('Enter');
  await verdict(page).waitFor();
  for (let i = 0; i < 8; i++) await shot(`frame-${i}`, { settle: 150 });
  await context.close();
}
