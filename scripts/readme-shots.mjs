// npm run readme:shots — rewrites the pictures of the README in docs/images from the current build.
// Needs `npm run build`. Starts its own server on port 8097 (SHOTS_PORT overrides) with the real question bank.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The dev container ships its Chromium here. CI and other machines use the default.
if (!process.env.CI && !process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync('/opt/pw-browsers'))
  process.env.PLAYWRIGHT_BROWSERS_PATH = '/opt/pw-browsers';
const { chromium } = await import('playwright');

const root = fileURLToPath(new URL('..', import.meta.url));
const out = path.join(root, 'docs/images');
const port = Number(process.env.SHOTS_PORT) || 8097;
const url = `http://127.0.0.1:${port}`;
/** Noon in New York on a fixed day, so that two runs show the same sheet. */
const NOW = Date.parse('2027-01-15T17:00:00Z');
/** The tier of the answer in each round: a mixed skyline that ends on the tallest tower. */
const TIERS = ['edge', 'crowded', 'darkpool', 'consensus', 'fattail', 'edge', 'fattail'];
/** The round whose reveal is pictured (from 0). */
const REVEAL_ROUND = 4;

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
  });
  server.once('exit', (code) => reject(new Error(`The server stopped with code ${code}.`)));
});

let browser;
try {
  await mkdir(out, { recursive: true });
  const clock = await fetch(`${url}/api/__test/clock`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ offsetMs: NOW - Date.now() }),
  });
  if (!clock.ok) throw new Error(`The clock hook answered ${clock.status}.`);
  browser = await chromium.launch();
  const context = await browser.newContext({
    baseURL: url,
    viewport: { width: 1280, height: 800 },
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);

  const shot = async (name) => {
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(1_500);
    const file = path.join(out, `${name}.jpg`);
    await page.screenshot({ path: file, type: 'jpeg', quality: 85 });
    console.log(`docs/images/${name}.jpg ${Math.round((await stat(file)).size / 1024)} KB`);
  };
  const start = page.getByRole('button', { name: /break ground/i });
  const input = page.getByRole('textbox', { name: /^Name / });
  const submit = page.getByRole('button', { name: /submit answer/i, disabled: false });
  const verdict = page.getByRole('region', { name: 'Result', exact: true });
  const done = page.getByRole('heading', { level: 1, name: /complete$/i });

  await page.goto('/');
  await start.waitFor();
  await shot('landing');
  await start.click();
  for (const [round, tier] of TIERS.entries()) {
    await submit.waitFor();
    const text = await input.getAttribute('aria-label');
    const answer = prompts.find((p) => p.text === text).answers.find((a) => a.tier === tier);
    await input.fill(answer.display);
    await input.press('Enter');
    await verdict.waitFor();
    if (round === REVEAL_ROUND) await shot('reveal');
    // Enter is ignored for a moment after the reveal opens.
    for (let i = 0; i < 8 && (await verdict.isVisible()); i++) {
      await page.waitForTimeout(500);
      await page.keyboard.press('Enter');
    }
  }
  await done.waitFor();
  await shot('results');
} finally {
  await browser?.close();
  server.removeAllListeners('exit');
  server.kill('SIGKILL');
}
