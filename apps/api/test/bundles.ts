import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ContentBundle } from '@quantillion/shared';

export const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const TSX = createRequire(import.meta.url).resolve('tsx/cli');

/** Builds the real content into a private file, so a parallel build cannot interfere, and reads it. */
export function buildRealBundle(): ContentBundle {
  const dir = mkdtempSync(path.join(tmpdir(), 'q-api-bundle-'));
  try {
    const out = path.join(dir, 'bundle.json');
    execFileSync(process.execPath, [TSX, 'packages/content/src/cli/build.ts', '--out', out], {
      cwd: ROOT,
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    return JSON.parse(readFileSync(out, 'utf8')) as ContentBundle;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
