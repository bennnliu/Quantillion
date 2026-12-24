import { fileURLToPath } from 'node:url';
import { matchAnswer } from '@quantillion/engine';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';
import { checkPromptFile } from './check';
import { createContentRepo, makeBundle } from './index';
import { listIds, loadBundle, loadFixtureBundle } from './load';
import { judgePanel } from './panel';
import { hasErrors } from './validate';

const bundle = loadFixtureBundle();
const repo = createContentRepo(bundle);

describe('createContentRepo', () => {
  it('serves prompts, cached indexes and sheets', () => {
    expect(repo.version).toMatch(/^[0-9a-f]{8}$/);
    expect(repo.all().map((p) => p.slot)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(repo.prompt('fx-river')?.label).toBe('River');
    expect(repo.prompt('nope')).toBeUndefined();
    expect(repo.index('nope')).toBeUndefined();
    expect(repo.index('fx-river')).toBe(repo.index('fx-river'));
    expect(repo.practicePromptIds(new Set(), Math.random)).toEqual(repo.dailyPromptIds(1));
  });

  it('wraps the schedule and returns copies', () => {
    const second = [...bundle.schedule[0]!].reverse();
    const two = createContentRepo(makeBundle(bundle.prompts, [bundle.schedule[0]!, second], []));
    expect(two.dailyPromptIds(2)).toEqual(second);
    expect(two.dailyPromptIds(3)).toEqual(bundle.schedule[0]);
    two.dailyPromptIds(1).pop();
    expect(two.dailyPromptIds(1)).toHaveLength(7);
    expect(() => two.dailyPromptIds(0)).toThrow(RangeError);
  });

  it('refuses an incomplete bundle', () => {
    expect(() => createContentRepo(makeBundle(bundle.prompts, [['gone']], []))).toThrow(/gone/);
    expect(() => createContentRepo(makeBundle(bundle.prompts, [], []))).toThrow(/empty schedule/);
    expect(() => createContentRepo(makeBundle(bundle.prompts.slice(1), bundle.schedule, []))).toThrow(/slot 1/);
  });

  it('versions the bundle by its content', () => {
    expect(makeBundle(bundle.prompts, bundle.schedule, []).version).toBe(bundle.version);
    expect(makeBundle(bundle.prompts, bundle.schedule, [['a', 'b']]).version).not.toBe(bundle.version);
    expect(() => loadBundle('/nonexistent/bundle.json')).toThrow(/content:build/);
  });
});

describe('browser safety', () => {
  it('the package index pulls in no Node module', async () => {
    const entry = fileURLToPath(new URL('./index.ts', import.meta.url));
    const out = await build({
      entryPoints: [entry],
      bundle: true,
      platform: 'browser',
      format: 'esm',
      write: false,
      logLevel: 'silent',
    });
    expect(out.errors).toEqual([]);
  });
});

describe('judgePanel', () => {
  const index = repo.index('fx-river')!;
  const at = (tier: string) => [...index.answers.values()].find((a) => a.tier === tier)!.display;
  it('accepts, rejects and applies both calibration rules', () => {
    const veryRare = at('veryrare');
    const rare = at('rare');
    const filler = ['zz1', 'zz2', 'zz3', 'zz4'];
    const r = judgePanel(
      index,
      new Map([
        ['a', [veryRare, 'Nile', 'zz3', 'zz4', 'zz5', rare]],
        ['b', [veryRare, 'Nile', ...filler, rare]],
        ['c', ['Nile', ...filler, rare]],
      ]),
    );
    expect(r.violations.map((v) => [v.rule, v.display])).toEqual([
      ['TOP5_TOO_RARE', veryRare],
      ['UNANIMOUS_TOO_RARE', rare],
    ]);
    expect(r.rejected.every((x) => x.kind === 'unknown')).toBe(true);
    expect(r.rejected).toHaveLength(11);
  });
});

// Real prompts join this list as their files appear; `npm run content:check` fails while any of the 42 is missing.
describe.each([...listIds('fixtures'), ...listIds('prompts')])('answers of %s', (id) => {
  it('have no content errors and all resolve to themselves', () => {
    const report = checkPromptFile(id);
    expect(report.issues.filter((i) => i.level === 'error')).toEqual([]);
    expect(hasErrors(report.issues)).toBe(false);
    const own = createContentRepo(makeBundle([...bundle.prompts, report.prompt!], bundle.schedule, [])).index(id)!;
    const wrong: string[] = [];
    for (const a of report.prompt!.answers) {
      for (const text of [a.display, ...a.aliases]) {
        const m = matchAnswer(own, text, { allowFuzzy: false });
        if (m.kind !== 'exact' || m.answerId !== a.id) wrong.push(`${text} -> ${JSON.stringify(m)}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});
