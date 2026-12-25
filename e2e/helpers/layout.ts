import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { type FakeOptions, FakeServer } from '../../apps/web/src/api/fake';
import { FAKE_SHEET } from '../../apps/web/src/api/fake-sheet';
import type { TransportRequest, TransportResponse } from '../../apps/web/src/api/transport';
import { ROOT } from './server';

/**
 * Layout sweep: the built page against an in-memory server with the longest content the game allows, walked through
 * window sizes. `audit` reads bounding boxes and reports what a player could not read or press.
 */

/* ---------- Worst-case content ---------- */

type Tier = NonNullable<FakeOptions['done']>[number];
/** The longest names of each tier and the longest fact in the question bank, and its longest prompt and rule. */
const LONG: Record<Exclude<Tier, 'none'>, string> = {
  consensus: 'Massachusetts Institute of Technology',
  crowded: 'Navier-Stokes existence and smoothness',
  offindex: 'Extraordinary Popular Delusions and the Madness of Crowds',
  edge: 'Principles for Dealing with the Changing World Order',
  darkpool: 'Kwiatkowski-Phillips-Schmidt-Shin',
  fattail: 'Law of the unconscious statistician',
};
const FACT =
  "The World Bank's 2022 rhino bond ties investors' extra payout to how fast black rhino numbers grow in two South African reserves.";
const PROMPT = 'Name a company that has been in the Dow Jones Industrial Average.';
const SCOPE = 'Named option structures. Long, short, call and put versions count once unless the name differs.';
const OPTIONS = ['Canadian Dollar', 'Singapore Dollar', 'Australian Dollar', 'United States Dollar'];
/** Longer than any four that the question bank offers together. */
export const LONG_OPTIONS = [
  'Price elasticity of demand in the long run',
  'North American Free Trade Agreement',
  'Massachusetts Institute of Technology',
  'Inter-American Development Bank',
];

for (const prompt of FAKE_SHEET) {
  prompt.text = PROMPT;
  prompt.scope = SCOPE;
  prompt.label = 'Probability distribution';
  prompt.category = 'MARKET STRUCTURE';
  prompt.answers = prompt.answers.map((a) => (a.tier === 'fattail' ? { ...a, fact: FACT } : a));
  for (const [tier, display] of Object.entries(LONG))
    prompt.answers.unshift({
      display,
      aka: [],
      tier: tier as keyof typeof LONG,
      ...(tier === 'fattail' && { fact: FACT }),
    });
  prompt.answers.find((a) => a.display === LONG.darkpool)!.aka = [
    'The other name of a long statistical test for stationarity 1',
  ];
  prompt.ambiguous = { text: 'dollar', options: OPTIONS };
}

/* ---------- States ---------- */

interface State {
  server?: FakeOptions;
  /** Acts on the loaded page. */
  play?: (page: Page, server: FakeServer) => Promise<unknown>;
  /** What shows that the state is reached. */
  ready: string;
  offline?: boolean;
}

const RICH: Tier[] = ['fattail', 'fattail', 'fattail', 'darkpool', 'fattail', 'fattail'];
const PERFECT: Tier[] = Array.from({ length: 7 }, () => 'fattail');
const MIXED: Tier[] = ['darkpool', 'fattail', 'darkpool', 'none', 'consensus', 'edge', 'fattail'];
const open = { elapsedMs: 5_000 };
const POST = (action: string) => (req: TransportRequest) => req.path.endsWith(action);

const type = (text: string) => async (page: Page) => {
  await page.locator('.q-strip__input').fill(text);
  await page.keyboard.press('Enter');
};
const fail = (match: (r: TransportRequest) => boolean, fault: 'hang' | 'network' | TransportResponse) => ({
  fault: (r: TransportRequest) => (match(r) ? fault : undefined),
});
const ambiguous = (options: string[]) =>
  fail(POST('/answer'), {
    status: 200,
    body: { status: 'ambiguous', options, attemptsLeft: 30, serverNow: Date.now() },
  });
/** The last prompt, so that the total is as wide as it gets. */
const reveal = (tier: Tier, server: FakeOptions = {}): State => ({
  server: { done: RICH, open: tier === 'none' ? { elapsedMs: 24_500 } : open, ...server },
  ...(tier !== 'none' && { play: type(LONG[tier]) }),
  ready: '.rv-name',
});
/** A finished practice sheet is not resumed: its results only follow the last prompt. */
const finish = async (page: Page) => {
  await type(LONG.fattail)(page);
  await page.locator('.rv-name').waitFor();
  await page.waitForTimeout(450);
  await page.keyboard.press('Enter');
  await page.getByText('Practice does not count toward').waitFor();
};
const start = async (page: Page) => page.locator('.q-strip__start').click();

export const STATES: Record<string, State> = {
  landing: { ready: '.landing-same' },
  'landing-offline': { ready: '.q-banner', offline: true },
  'landing-start-failed': { server: fail(POST('/start'), 'network'), play: start, ready: '.landing-error' },
  'landing-rate': {
    server: fail(POST('/runs'), { status: 429, body: undefined }),
    play: start,
    ready: '.q-banner[data-tone="error"]',
  },
  countdown: { server: { done: RICH, open: { elapsedMs: -2_500 } }, ready: '.q-timer__lead' },
  round: { server: { done: RICH, open }, ready: '.q-strip__input' },
  'round-first': { server: { open }, ready: '.q-strip__input' },
  'round-unknown': { server: { done: RICH, open }, play: type('W'.repeat(60)), ready: '.q-quoted' },
  'round-suggest': {
    server: { done: RICH, open },
    play: type('Extraordinary Popular Delusions and the Madness of Crowdss'),
    ready: '.q-status__actions .q-btn',
  },
  'round-ambiguous': { server: { done: RICH, open }, play: type('dollar'), ready: '.q-status__actions .q-chip' },
  'round-ambiguous-long': {
    server: { done: RICH, open, ...ambiguous(LONG_OPTIONS) },
    play: type('American'),
    ready: '.q-status__actions .q-chip',
  },
  'round-ambiguous-bernoulli': {
    server: {
      done: RICH,
      open,
      ...ambiguous(['Daniel Bernoulli', 'Jacob Bernoulli', 'Johann Bernoulli', 'Nicolaus Bernoulli']),
    },
    play: type('Bernoulli'),
    ready: '.q-status__actions .q-chip',
  },
  'round-ambiguous-quote': {
    server: {
      done: RICH,
      open,
      ...ambiguous(['Wall Street Crash of 1929', 'Black Monday', 'Black Tuesday', 'Black Thursday']),
    },
    play: type('a stock market crash'),
    ready: '.q-status__actions .q-chip',
  },
  'round-ambiguous-cds': {
    server: { done: RICH, open, ...ambiguous(['Credit default swap', 'Certificate of deposit']) },
    play: type('CDS'),
    ready: '.q-status__actions .q-chip',
  },
  'round-ambiguous-name': {
    server: {
      done: RICH,
      open,
      ...ambiguous([]),
    },
    play: type('Featherstonehaugh-Cholmondeley'),
    ready: '.q-quoted',
  },
  'round-locked': {
    server: { done: RICH, open: { ...open, attempts: 40 } },
    ready: '.q-strip[data-mode="closed"]',
  },
  'round-retrying': {
    server: { done: RICH, open, ...fail(POST('/answer'), 'network') },
    play: type('Yakutsk'),
    ready: '.q-status[data-tone="error"]',
  },
  'round-rate': {
    server: { done: RICH, open, ...fail(POST('/answer'), { status: 429, body: undefined }) },
    play: type('Yakutsk'),
    ready: '.q-banner[data-tone="error"]',
  },
  'round-offline': { server: { done: RICH, open }, ready: '.q-banner', offline: true },
  'closing-down': {
    server: { done: RICH, open: { elapsedMs: 24_000 }, ...fail((r) => /answer|close/.test(r.path), 'network') },
    ready: '.q-banner .q-btn',
  },
  'reveal-none': reveal('none'),
  'reveal-consensus': reveal('consensus'),
  'reveal-crowded': reveal('crowded'),
  'reveal-offindex': reveal('offindex'),
  'reveal-edge': reveal('edge'),
  'reveal-darkpool': reveal('darkpool'),
  'reveal-fattail': reveal('fattail'),
  'reveal-tally': { ...reveal('fattail', { tally: { count: 12, total: 2400 } }), ready: '.rv-tally' },
  'reveal-alias': {
    server: { done: RICH, open },
    play: type('The other name of a long statistical test for stationarity 1'),
    ready: '.rv-alias',
  },
  'reveal-offline': { ...reveal('fattail'), offline: true, ready: '.q-banner' },
  'reveal-start-failed': {
    server: { done: [...RICH.slice(0, 5), 'fattail'], ...fail(POST('/start'), 'network') },
    play: async (page) => {
      await page.waitForTimeout(450);
      await page.keyboard.press('Enter');
    },
    ready: '.rv-error',
  },
  results: { server: { done: PERFECT }, ready: '.results__rank' },
  'results-mixed': {
    server: { done: MIXED, tally: { count: 12, total: 2400 }, percentile: { below: 1034, sample: 1240 } },
    ready: '.results__rank',
  },
  'results-offline': { server: { done: PERFECT }, offline: true, ready: '.q-banner' },
  'results-copy': {
    server: { done: PERFECT },
    play: (page) => page.getByRole('button', { name: 'Copy result' }).click(),
    ready: '.results__fallback',
  },
  'results-new-day': {
    server: { done: PERFECT },
    play: (page, server) => {
      server.skew = 86_400_000;
      return page.evaluate(() => {
        Object.assign(window, { dateShift: 86_400_000 });
        document.dispatchEvent(new Event('visibilitychange'));
      });
    },
    ready: '.results .q-banner',
  },
  practice: { server: { mode: 'practice', done: RICH, open }, play: finish, ready: '.results__rank' },
  'practice-copy': {
    server: { mode: 'practice', done: RICH, open },
    play: async (page) => {
      await finish(page);
      await page.getByRole('button', { name: 'Copy result' }).click();
    },
    ready: '.results__fallback',
  },
  help: { play: (page) => page.locator('.q-header__help').click(), ready: 'dialog[open]' },
  answers: {
    server: { done: PERFECT, tally: { count: 12, total: 2400 } },
    play: async (page) => {
      await page
        .getByRole('button', { name: /^View all/ })
        .first()
        .click();
      await page.locator('.q-dialog .q-chip', { hasText: 'Fat Tail' }).click();
    },
    ready: '.q-dialog .results-answer',
  },
};

/** WCAG 1.4.12: what a reader may set without losing anything. */
const SPACING =
  '*{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}p{margin-bottom:2em!important}';

/**
 * Some systems round the width of every letter to whole pixels: 8 instead of 7.8 px for the mono at 13 px. A long line
 * is then 6 px wider than anywhere else, as on GitHub's machines. Drawn lettering has to have room for that.
 */
const ROUNDED = '.q-art.q-art.q-art svg :is(text, tspan):not([letter-spacing]) { letter-spacing: 0.2px !important; }';

const DIST = process.env.LAYOUT_DIST ?? path.join(ROOT, 'apps/web/dist');
const MIME: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
};
export const ORIGIN = 'http://quantillion.example';

/** Loads the page into a state. No server process: page and API are answered here. */
export async function enter(
  page: Page,
  name: string,
  options: { spacing?: boolean; rounded?: boolean } = {},
): Promise<void> {
  const state = STATES[name]!;
  const server = new FakeServer(state.server);
  // The watercolour is slow to paint and nothing here depends on it.
  if (!process.env.LAYOUT_PAINT)
    await page.addInitScript(() => {
      HTMLCanvasElement.prototype.getContext = () => null;
    });
  await page.addInitScript(() => {
    // The clock can be stopped, so that a round lasts as long as the walk.
    const real = performance.now.bind(performance);
    let stopped: number | null = null;
    // A device that slept: only Date moves on. The app may keep hold of Date.now, so it is replaced before it loads.
    const date = Date.now;
    Date.now = () => date() + ((window as unknown as { dateShift?: number }).dateShift ?? 0);
    performance.now = () => stopped ?? real();
    Object.assign(window, { stopClock: () => (stopped = real()) });
    Object.defineProperty(navigator, 'clipboard', { value: undefined });
  });
  await page.route(`${ORIGIN}/**`, async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname.startsWith('/api/')) {
      const request: TransportRequest = {
        method: route.request().method() as 'GET' | 'POST',
        path: pathname.slice(4),
        body: route.request().postDataJSON(),
        signal: new AbortController().signal,
      };
      try {
        const { status, body } = await server.request(request);
        await route.fulfill({ status, json: body ?? 'x' });
      } catch {
        await route.abort();
      }
      return;
    }
    const file = path.join(DIST, pathname === '/' ? 'index.html' : pathname);
    if (!existsSync(file)) return route.fulfill({ status: 404 });
    await route.fulfill({
      body: readFileSync(file),
      contentType: MIME[path.extname(file)] ?? 'application/octet-stream',
    });
  });
  await page.goto(ORIGIN);
  await page.evaluate(() => document.fonts.ready);
  if (state.play) {
    await page.locator('.stage').waitFor();
    await page.locator('.q-strip__start, .q-strip[data-mode="live"], .rv, .results__rank').first().waitFor();
    await state.play(page, server);
  }
  if (state.offline) await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.locator(state.ready).first().waitFor({ state: 'attached' });
  if (options.spacing) await page.addStyleTag({ content: SPACING });
  if (options.rounded) await page.addStyleTag({ content: ROUNDED });
  await page.evaluate(() => (window as unknown as { stopClock(): void }).stopClock());
}

/** The two results layouts are different trees: what was open in one is opened again in the other. */
export async function restore(page: Page, name: string): Promise<void> {
  if (name.endsWith('-copy') && !(await page.locator('.results__fallback').count()))
    await page.getByRole('button', { name: 'Copy result' }).click();
  await page.evaluate(() => window.scrollTo(0, 0));
}

/** Resizes and waits until the page has drawn itself for the new window. */
export async function resize(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.evaluate(async () => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    window.scrollTo(0, 0);
    for (const el of document.querySelectorAll(
      '.q-dialog__sheet, .q-dialog__body, .q-status__actions, .results-chips, .stage-lead',
    ))
      el.scrollTo(0, 0);
    for (let i = 0; i < 4; i++) await frame();
  });
}

/* ---------- The audit ---------- */

/** Everything on the page that is cut off, covered, off the sheet or printed over something else. */
export function audit(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    interface Box {
      l: number;
      t: number;
      r: number;
      b: number;
    }
    const problems = new Set<string>();
    const W = document.documentElement.clientWidth;
    const H = window.innerHeight;
    const dialog = document.querySelector('dialog[open]');
    const root: Element = dialog ?? document.querySelector('.stage-page')!;
    const flows = document.documentElement.scrollHeight > H + 1;
    if (document.documentElement.scrollWidth > W + 1)
      problems.add(`page is ${document.documentElement.scrollWidth} wide`);

    const say = (el: Element) => {
      const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 28);
      const cls = (el.getAttribute('class') ?? '').split(' ')[0];
      return `${cls || el.tagName.toLowerCase()} "${text}"`;
    };
    const hiddenBySelf = (el: Element) => {
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return true;
      for (let e: Element | null = el; e; e = e.parentElement) {
        const s = getComputedStyle(e);
        if (s.clipPath.startsWith('inset(50%')) return true;
      }
      return false;
    };
    const meets = (a: Box, b: Box, by = 1.5) =>
      Math.min(a.r, b.r) - Math.max(a.l, b.l) > by && Math.min(a.b, b.b) - Math.max(a.t, b.t) > by;
    const round = (b: Box) => `[${[b.l, b.t, b.r, b.b].map(Math.round).join(' ')}]`;
    const pinned = (el: Element) => {
      for (let e: Element | null = el; e && e !== root; e = e.parentElement)
        if (getComputedStyle(e).position === 'sticky' || getComputedStyle(e).position === 'fixed') return e;
      return null;
    };

    /** The part of a box that its scrolling and clipping ancestors show, and whether the rest can be scrolled to. */
    const clipTo = (el: Element, box: Box) => {
      let { l, t, r, b } = box;
      let cut: Element | null = null;
      for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
        if (e instanceof SVGElement) continue;
        const s = getComputedStyle(e);
        if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
        const q = e.getBoundingClientRect();
        const scrollsX = /auto|scroll/.test(s.overflowX) && e.scrollWidth > e.clientWidth;
        const scrollsY = /auto|scroll/.test(s.overflowY) && e.scrollHeight > e.clientHeight;
        const outX = s.overflowX !== 'visible' && (l < q.left - 1.5 || r > q.right + 1.5);
        const outY = s.overflowY !== 'visible' && s.overflowY !== 'clip' && (t < q.top - 1.5 || b > q.bottom + 1.5);
        if ((outX && !scrollsX) || (outY && !scrollsY)) cut ??= e;
        if (s.overflowX !== 'visible') [l, r] = [Math.max(l, q.left), Math.min(r, q.right)];
        if (s.overflowY !== 'visible') [t, b] = [Math.max(t, q.top), Math.min(b, q.bottom)];
      }
      return { shown: { l, t, r, b }, cut };
    };

    /* Text: one entry per line, reduced to the height of its capitals. */
    interface Line {
      el: Element;
      box: Box;
      art: boolean;
      pin: Element | null;
    }
    const lines: Line[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const paper = document.querySelector('.q-title-block');
    const seen = new Map<Element, boolean>();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      // Below the start button and the stamped answer the strip keeps its own glyph.
      if (!el || !n.textContent?.trim() || el.closest('style, .q-title-block, g[transform*="rotate"]')) continue;
      if (el.matches(':is([data-mode="start"], [data-mode="stamped"]) .q-strip__body > .q-strip__glyph')) continue;
      if (!seen.has(el)) seen.set(el, hiddenBySelf(el));
      if (seen.get(el)) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const size = Number.parseFloat(getComputedStyle(el).fontSize);
      const pin = pinned(el);
      for (const q of range.getClientRects()) {
        if (q.width < 1) continue;
        const mid = (q.top + q.bottom) / 2;
        const full = { l: q.left + 0.5, r: q.right - 0.5, t: mid - size * 0.36, b: mid + size * 0.36 };
        const art = !!el.closest('.q-art, .rv-hero');
        const { shown, cut } = clipTo(el, full);
        if (cut) problems.add(`${art ? 'art, ' : ''}cut: ${say(el)} by ${say(cut)} ${round(full)}`);
        if (shown.r - shown.l < 1 || shown.b - shown.t < 2) continue;
        if (shown.l < -0.5 || shown.r > W + 0.5) problems.add(`off the side: ${say(el)} ${round(full)}`);
        if (shown.t < -0.5 || (!flows && shown.b > H + 0.5)) problems.add(`off the sheet: ${say(el)} ${round(full)}`);
        lines.push({ el, box: shown, art, pin });
      }
    }
    for (const el of root.querySelectorAll<HTMLElement>('*'))
      if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && getComputedStyle(el).textOverflow === 'ellipsis')
        if (!hiddenBySelf(el) && !(el instanceof HTMLInputElement)) problems.add(`shortened: ${say(el)}`);

    /* Over one another. What lies on an opaque card over the sheet covers on purpose; `covered` looks at that. */
    const layer = (el: Element) => el.closest('.results__fallback, .q-banner, .rv-next, .rv-error');
    for (let i = 0; i < lines.length; i++)
      for (let j = i + 1; j < lines.length; j++) {
        const [a, b] = [lines[i]!, lines[j]!];
        if (a.pin !== b.pin || a.el === b.el) continue;
        if (layer(a.el) !== layer(b.el)) continue;
        if (a.box.t > b.box.b || b.box.t > a.box.b || !meets(a.box, b.box)) continue;
        problems.add(
          `${a.art && b.art ? 'art, ' : ''}over one another: ${say(a.el)} ${round(a.box)} and ${say(b.el)} ${round(b.box)}`,
        );
      }

    /* A message over the roof labels. The landing's drawing is only a specimen. */
    for (const banner of root.querySelectorAll('[data-screen="round"] .q-banner')) {
      const q = banner.getBoundingClientRect();
      const box = { l: q.left, t: q.top, r: q.right, b: q.bottom };
      for (const line of lines)
        if (line.art && !hiddenBySelf(banner) && meets(box, line.box))
          problems.add(`banner over: ${say(line.el)} ${round(line.box)} by ${round(box)}`);
    }

    /* Drawing over words. */
    const wide = !!root.querySelector('[data-layout="wide"]:not([data-low])');
    const drawn = [...root.querySelectorAll('.q-art > svg > g > g[transform^="translate"], .rv-hero svg')]
      .map((el) => ({ el, q: el.getBoundingClientRect() }))
      .filter(({ el, q }) => q.width > 6 && q.height > 6 && !hiddenBySelf(el))
      // On a wide sheet a spire may pass behind a message, which has a halo. The tower itself may not.
      .map(({ q }) => ({ l: q.left, t: q.top + (wide ? q.height * 0.25 : 0), r: q.right, b: q.bottom }));
    for (const line of lines)
      if (!line.art && !layer(line.el) && drawn.some((d) => meets(d, line.box, 2)))
        problems.add(`drawing over: ${say(line.el)} ${round(line.box)}`);
    if (paper && !dialog) {
      const q = paper.getBoundingClientRect();
      const block = { l: q.left, t: q.top, r: q.right, b: q.bottom };
      if (q.width > 0 && !flows)
        for (const line of lines)
          if (meets(block, line.box)) problems.add(`on the title block: ${say(line.el)} ${round(line.box)}`);
    }
    /* The clock's line against words. */
    for (const half of root.querySelectorAll('.q-timer__half')) {
      const q = half.getBoundingClientRect();
      if (q.width < 1 || q.height < 1) continue;
      const mid = (q.top + q.bottom) / 2;
      const bar = { l: q.left - 6, r: q.right + 6, t: mid - 6, b: mid + 6 };
      for (const line of lines)
        if (!line.el.closest('.q-timer') && meets(bar, line.box, 0))
          problems.add(`clock over: ${say(line.el)} ${round(line.box)}`);
    }

    /* The words of a button stand on it. */
    for (const { el, box } of lines) {
      const q = el.closest('button, .q-chip')?.getBoundingClientRect();
      if (q && (box.l < q.left - 1 || box.r > q.right + 1 || box.t < q.top - 1 || box.b > q.bottom + 1))
        problems.add(`spills: ${say(el)} ${round(box)}`);
    }

    /* Controls: each can be brought into view and pressed at its centre and near its corners. */
    const controls = [...root.querySelectorAll<HTMLElement>('button, input, textarea, a[href]')].filter(
      (el) => !hiddenBySelf(el) && el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled,
    );
    for (const el of controls) {
      let q = el.getBoundingClientRect();
      if (q.left < -0.5 || q.right > W + 0.5) {
        const scroller = el.closest('.q-status__actions, .results-chips');
        if (!scroller) problems.add(`control off the side: ${say(el)}`);
      }
      if (!flows && !dialog && (q.top < -0.5 || q.bottom > H + 0.5)) problems.add(`control off the sheet: ${say(el)}`);
      if (q.top < 0 || q.bottom > H || q.left < 0 || q.right > W || dialog || el.closest('.q-status__actions')) {
        el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
        q = el.getBoundingClientRect();
      }
      const [dx, dy] = [Math.min(10, q.width / 4), Math.min(8, q.height / 4)];
      const points = [
        [(q.left + q.right) / 2, (q.top + q.bottom) / 2],
        [q.left + dx, q.top + dy],
        [q.right - dx, q.top + dy],
        [q.left + dx, q.bottom - dy],
        [q.right - dx, q.bottom - dy],
      ] as const;
      for (const [x, y] of points) {
        const hit = document.elementFromPoint(x, y);
        if (hit && (el.contains(hit) || (el instanceof HTMLInputElement && el.closest('.q-strip')?.contains(hit))))
          continue;
        problems.add(`covered: ${say(el)} at ${Math.round(x)},${Math.round(y)} by ${hit ? say(hit) : 'nothing'}`);
        break;
      }
      if (el instanceof HTMLTextAreaElement && el.scrollHeight > el.clientHeight + 1)
        problems.add(`cut: textarea shows ${el.clientHeight} of ${el.scrollHeight}`);
    }
    window.scrollTo(0, 0);

    /* Words under something opaque: text is looked for at its own middle. */
    for (const el of root.querySelectorAll('.q-dialog__sheet, .q-dialog__body, .q-status__actions, .results-chips'))
      el.scrollTo(0, 0);
    const force = document.createElement('style');
    force.textContent =
      '*{pointer-events:auto!important}.q-art,.q-art *,.stage-massing,.stage-massing *,.stage-sky{pointer-events:none!important}';
    document.head.append(force);
    const opaque = (e: Element) => {
      if (hiddenBySelf(e)) return false;
      const alpha = /rgba?\([^)]*[,/] ?([\d.]+)\)/.exec(getComputedStyle(e).backgroundColor);
      const color = getComputedStyle(e).backgroundColor;
      return color.startsWith('rgb(') || color.startsWith('color(') || Number(alpha?.[1] ?? 0) > 0.5;
    };
    for (const line of lines) {
      if (line.art) continue;
      const { l, r, t, b } = line.box;
      const y = (t + b) / 2;
      if (y < 0 || y > H) continue;
      if (dialog && b > H) continue;
      for (const x of [l + 3, (l + r) / 2, r - 3]) {
        const stack = document.elementsFromPoint(x, y);
        const own = stack.findIndex((e) => e.contains(line.el));
        const hit = stack.slice(0, Math.max(0, own)).find((e) => !line.el.contains(e) && opaque(e));
        if (!hit) continue;
        // The reveal scrolls under its button, a list under the head of its dialog.
        if (flows && hit.closest('.rv-next')) continue;
        // Results scroll to anything that a card hides for the moment, except controls: see above.
        if (hit.closest('.results__fallback')) continue;
        // The button of the reveal must not move under the thumb, so its error lies on the fact.
        if (hit.closest('.rv-error')) continue;
        problems.add(`under ${say(hit)}: ${say(line.el)} ${round(line.box)}`);
        break;
      }
    }
    force.remove();
    return [...problems];
  });
}
