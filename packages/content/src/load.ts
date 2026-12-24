// Node only: reads content from disk. Import it as '@quantillion/content/load'; never from index.ts.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type ContentBundle, PromptFileSchema } from '@quantillion/shared';
import { makeBundle } from './bundle';
import { expandPrompt } from './expand';

/** packages/content. Pass explicit paths when running from a bundled file. */
export function contentRoot(): string {
  return fileURLToPath(new URL('../', import.meta.url));
}

export const isFixtureId = (id: string): boolean => id.startsWith('fx-');

export function promptPath(id: string, root = contentRoot()): string {
  return join(root, isFixtureId(id) ? 'fixtures' : 'prompts', `${id}.json`);
}

/** Sorted ids of the JSON files in a folder of packages/content. */
export function listIds(folder: 'prompts' | 'fixtures' | 'panel', root = contentRoot()): string[] {
  const dir = join(root, folder);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.slice(0, -'.json'.length))
    .sort();
}

export function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** The generated bundle (`npm run content:build`). */
export function loadBundle(path = join(contentRoot(), 'dist', 'bundle.json')): ContentBundle {
  if (!existsSync(path)) throw new Error(`No content bundle at ${path}. Run "npm run content:build" first.`);
  return readJson(path) as ContentBundle;
}

/** The seven test fixtures as a bundle with a one-row schedule. Reads the sources, so it needs no build step. */
export function loadFixtureBundle(root = contentRoot()): ContentBundle {
  const prompts = listIds('fixtures', root)
    .map((id) => expandPrompt(PromptFileSchema.parse(readJson(promptPath(id, root)))))
    .sort((a, b) => a.slot - b.slot);
  return makeBundle(prompts, [prompts.map((p) => p.id)], []);
}
