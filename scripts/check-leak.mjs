// Fails when answers can reach the browser: searches apps/web/dist for answer text and
// content-file keys, and apps/web sources for imports of server-side packages.
//   node scripts/check-leak.mjs              check the real build
//   node scripts/check-leak.mjs --self-test  prove the check catches planted leaks
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TAIL_SAMPLE = 200;
const TEXT_FILE = /\.(html|js|mjs|cjs|css|json|map|svg|txt|webmanifest|xml)$/i;
const SOURCE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs|html)$/i;
const SKIP_DIRS = new Set(['node_modules', 'dist']);
// Answers that are also words of the page itself or of React: a key name, a tag, a tier name, a label. A real leak
// would bring other answers with it.
const PAGE_WORDS = new Set(['F5', 'Edge', 'Yours', 'P', 'S', 'h2', 'mouse', 'retrying']);
const FORBIDDEN_KEYS = [/(["'`])(tail|aliases)\1/, /\baliases:\[/];
// from '…', import '…', import('…'), require('…')
const IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)(["'`])([^"'`\n]+)\1/g;
const SERVER_MODULE =
  /^@quantillion\/(engine|content|api)(\/|$)|(^|\/)(packages\/(engine|content)|apps\/api|(\.\.\/)+(engine|content|api)\/src)(\/|$)/;

function walk(dir, pattern) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return SKIP_DIRS.has(entry.name) || entry.name.startsWith('.') ? [] : walk(full, pattern);
    return pattern.test(entry.name) ? [full] : [];
  });
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Turns the \uXXXX and \xXX escapes a minifier may emit back into characters.
const unescapeJs = (text) =>
  text.replace(/\\u\{([0-9a-fA-F]+)\}|\\u([0-9a-fA-F]{4})|\\x([0-9a-fA-F]{2})/g, (_, a, b, c) =>
    String.fromCodePoint(Number.parseInt(a ?? b ?? c, 16)),
  );

// A phrase is matched as whole words anywhere. A single word ("Map", "Number") also occurs in
// ordinary minified code, so it counts only as a data value: quoted, or a "Display|alias" tail entry.
function answerPattern(display) {
  const text = escapeRegExp(display);
  if (/\s/.test(display)) return new RegExp(`(?<![\\p{L}\\p{N}_])${text}(?![\\p{L}\\p{N}_])`, 'u');
  return new RegExp(`(["'\`])${text}(\\1|\\|)`, 'u');
}

// Deterministic per content version, so a failure can be reproduced.
function sample(items, count, seed) {
  let state = [...seed].reduce((hash, ch) => Math.imul(hash ^ ch.codePointAt(0), 16777619) >>> 0, 2166136261);
  const pool = [...items];
  const size = Math.min(count, pool.length);
  for (let i = 0; i < size; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = i + Math.floor((state / 2 ** 32) * (pool.length - i));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, size);
}

export function checkLeak(root) {
  const problems = [];
  const dist = path.join(root, 'apps/web/dist');
  const bundleFile = path.join(root, 'packages/content/dist/bundle.json');
  const web = path.join(root, 'apps/web');

  if (!existsSync(bundleFile)) return ['missing packages/content/dist/bundle.json (run npm run content:build)'];
  if (!existsSync(path.join(dist, 'index.html'))) return ['missing apps/web/dist/index.html (run npm run build)'];

  const bundle = JSON.parse(readFileSync(bundleFile, 'utf8'));
  const answers = bundle.prompts.flatMap((prompt) => prompt.answers);
  const jackpots = answers.filter((a) => a.tier === 'fattail').map((a) => a.display);
  // The default tier is what the compact "tail" of a prompt file expands to.
  const tail = [...new Set(answers.filter((a) => a.tier === 'darkpool').map((a) => a.display))].filter(
    (display) => !PAGE_WORDS.has(display),
  );
  if (jackpots.length === 0 || tail.length === 0)
    return ['content bundle has no Fat Tail or tail answers to search for'];

  const needles = [...new Set([...jackpots, ...sample(tail, TAIL_SAMPLE, String(bundle.version))])].map((display) => ({
    display,
    pattern: answerPattern(display),
  }));

  for (const file of walk(dist, TEXT_FILE)) {
    const name = path.relative(root, file);
    const text = unescapeJs(readFileSync(file, 'utf8'));
    for (const { display, pattern } of needles) {
      if (pattern.test(text)) problems.push(`${name}: contains the answer "${display}"`);
    }
    for (const key of FORBIDDEN_KEYS) {
      const hit = text.match(key);
      if (hit) problems.push(`${name}: contains ${hit[0]}`);
    }
  }

  for (const file of walk(web, SOURCE_FILE)) {
    for (const [, , specifier] of readFileSync(file, 'utf8').matchAll(IMPORT)) {
      if (SERVER_MODULE.test(specifier)) problems.push(`${path.relative(root, file)}: imports "${specifier}"`);
    }
  }
  return problems;
}

function selfTest() {
  const root = mkdtempSync(path.join(tmpdir(), 'q-check-leak-'));
  const put = (file, text) => {
    const full = path.join(root, file);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, text);
  };
  const answers = [
    { display: 'Bhutanese ngultrum', tier: 'fattail' },
    { display: 'Xi', tier: 'fattail' },
    { display: 'Vanuatu vatu', tier: 'darkpool' },
    { display: 'Samoan tālā', tier: 'darkpool' },
    { display: 'Map', tier: 'darkpool' },
  ];
  const cleanJs = 'var Xi=new Map;const copy="tail risk, details";import("./chunk.js")';
  const cleanSource = "import { TIERS } from '@quantillion/shared';\nimport x from '../api/client';\n";
  try {
    assert.match(checkLeak(root)[0], /bundle\.json/);
    put('packages/content/dist/bundle.json', JSON.stringify({ version: 'v1', prompts: [{ answers }] }));
    assert.match(checkLeak(root)[0], /index\.html/);
    put('apps/web/dist/index.html', '<!doctype html>');
    put('apps/web/dist/assets/app.js', cleanJs);
    put('apps/web/src/state/a.ts', cleanSource);
    assert.deepEqual(checkLeak(root), [], 'clean build must pass');

    const leaks = [
      'x="Bhutanese ngultrum"',
      "x='Xi'",
      'x="Vanuatu vatu|vatu|vuv"',
      'x="Samoan t\\u0101l\\u0101"',
      'x=["Map|cartography"]',
      'x={"tail":[]}',
      'x="aliases"',
      'x={aliases:[]}',
    ];
    for (const leak of leaks) {
      put('apps/web/dist/assets/app.js', `${cleanJs};${leak}`);
      assert.ok(checkLeak(root).length > 0, `missed leak: ${leak}`);
    }
    put('apps/web/dist/assets/app.js', cleanJs);

    const imports = [
      "import { matchAnswer } from '@quantillion/engine';",
      "import type { ContentRepo } from '@quantillion/content/load';",
      "const app = await import('@quantillion/api');",
      "import '../../../../packages/content/src/index';",
      "import data from '../../../../packages/content/dist/bundle.json';",
      "export * from '../../../api/src/app';",
    ];
    for (const line of imports) {
      put('apps/web/src/state/a.ts', line);
      assert.ok(checkLeak(root).length > 0, `missed import: ${line}`);
    }
    console.log(`check-leak self-test passed (${leaks.length} leaks and ${imports.length} imports caught).`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

if (process.argv.includes('--self-test')) {
  selfTest();
} else {
  const problems = checkLeak(fileURLToPath(new URL('..', import.meta.url)));
  if (problems.length > 0) {
    console.error(`check-leak: ${problems.length} problem(s)\n${problems.join('\n')}`);
    process.exit(1);
  }
  console.log('check-leak: no answers in the web build and no server imports in apps/web.');
}
