// Captures every gate G1 picture from the art lab into artifacts/art/.
// Starts its own Vite on port 5201 (or uses one that is already there).
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';

if (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync('/opt/pw-browsers'))
  process.env.PLAYWRIGHT_BROWSERS_PATH = '/opt/pw-browsers';
const { chromium } = await import('playwright');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'artifacts/art');
const only = process.argv.slice(2);
const PORT = 5201;
const URL_ = `http://localhost:${PORT}/art-lab.html`;
await mkdir(out, { recursive: true });

let server;
if (
  !(await fetch(URL_).then(
    (r) => r.ok,
    () => false,
  ))
) {
  server = await createServer({
    configFile: false,
    root: join(root, 'apps/web'),
    cacheDir: join(root, 'node_modules/.vite-ART1'),
    plugins: [react()],
    logLevel: 'warn',
    server: { port: PORT, strictPort: true },
    optimizeDeps: { entries: ['art-lab.html'] },
  });
  await server.listen();
}

const browser = await chromium.launch();
let failed = 0;
const queue = [];
const shot = (...a) => queue.push(() => take(...a));
async function take(name, query, { w = 1440, h = 900, dpr = 1, clip, wait = 900 } = {}) {
  if (only.length && !only.some((o) => name.includes(o))) return;
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
  page.on('pageerror', (e) => {
    failed++;
    console.error(name, e.message);
  });
  await page.goto(`${URL_}?${query}`);
  await page.waitForSelector('#root > *');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(wait);
  await page.screenshot({ path: join(out, `${name}.png`), ...(clip ? { clip } : {}) });
  await page.close();
  console.log(name);
}

shot('tiers-1440', 'view=tiers', { h: 740, wait: 2500 });
shot('tiers-2x', 'view=tiers', { h: 740, dpr: 2, wait: 3500 });
shot('skyline-full-a', 'view=skyline&set=a');
shot('skyline-full-b', 'view=skyline&set=b');
shot('skyline-round-c', 'view=skyline&set=c');
shot('skyline-1280x720', 'view=skyline&set=b&h=330', { w: 1280, h: 720 });
shot('skyline-768', 'view=skyline&set=b&h=360', { w: 768, h: 700 });
shot('skyline-compact-390', 'view=skyline&set=b&size=compact&h=230', { w: 390, h: 250, dpr: 2 });
shot('skyline-mini-390', 'view=skyline&set=b&size=mini&h=56', { w: 390, h: 70, dpr: 3 });
shot('sizes-and-glyphs', 'view=sizes', { w: 420, h: 690, dpr: 2 });
for (const t of ['none', 'consensus', 'crowded', 'offindex', 'edge', 'darkpool', 'fattail'])
  shot(`hero-${t}`, `view=hero&tier=${t}`, { w: 420, h: 690, dpr: 2 });
shot('zoom-corner', 'view=skyline&set=a', {
  dpr: 4,
  clip: { x: 295, y: 505, width: 150, height: 110 },
  wait: 1500,
});
shot('zoom-pavilion', 'view=skyline&set=a', {
  dpr: 4,
  clip: { x: 125, y: 660, width: 180, height: 95 },
  wait: 1500,
});
shot('skyline-low-average', 'view=skyline&set=d');
shot('skyline-last-plot', 'view=skyline&set=e');
shot('skyline-768-e', 'view=skyline&set=e&h=300', { w: 768, h: 620 });
shot('skyline-768-d', 'view=skyline&set=d&h=300', { w: 768, h: 620 });
shot('skyline-compact-390-e', 'view=skyline&set=e&size=compact&h=230', { w: 390, h: 250, dpr: 2 });
shot('skyline-compact-390-d', 'view=skyline&set=d&size=compact&h=200', { w: 390, h: 220, dpr: 2 });
shot('average-sweep', 'view=skyline&set=e&sweep&t=480');
shot('specimen-mini', 'view=landing&size=mini&h=56&t=99999', { w: 390, h: 200, dpr: 3 });
shot('specimen-compact', 'view=landing&size=compact&h=230&t=99999', { w: 390, h: 400, dpr: 2 });
shot('zoom-glass', 'view=skyline&set=b', { dpr: 3, clip: { x: 290, y: 400, width: 440, height: 345 }, wait: 1500 });
shot('landing-specimen', 'view=landing&t=99999');
shot('paper-only', 'view=paper');

const frame = { clip: { x: 640, y: 290, width: 330, height: 520 } };
const frames = (tier, n, end) => {
  for (let i = 0; i < n; i++)
    shot(
      `reveal-${tier}-f${String(i).padStart(2, '0')}`,
      `view=motion&tier=${tier}&t=${Math.round((end * i) / (n - 1))}`,
      frame,
    );
};
frames('edge', 11, 1800);
frames('fattail', 15, 2800);
frames('none', 5, 400);

// Three pages at a time.
await Promise.all(
  Array.from({ length: 3 }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) await job();
  }),
);

// Skyline at 25 %, without colour.
if (!only.length || only.includes('grey-thumb')) {
  const page = await browser.newPage({ viewport: { width: 360, height: 225 } });
  const src = `data:image/png;base64,${(await readFile(join(out, 'skyline-full-b.png'))).toString('base64')}`;
  await page.setContent(`<style>body{margin:0}</style><img style="width:360px;filter:grayscale(1)" src="${src}">`);
  await page.screenshot({ path: join(out, 'grey-thumb.png') });
  await page.close();
  console.log('grey-thumb');
}

await browser.close();
await server?.close();
process.exit(failed ? 1 : 0);
