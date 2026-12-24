import { existsSync } from 'node:fs';
import path from 'node:path';

export interface Builds {
  webDir: string;
  apiDir: string;
  /** True when a build is missing and stand-in files are used. Such a template refuses to deploy. */
  placeholder: boolean;
}

/** Finds the web and API builds. Without them it throws, unless placeholders are allowed (`npm run synth`). */
export function findBuilds(repoRoot: string, allowPlaceholder: boolean): Builds {
  const webDir = path.join(repoRoot, 'apps/web/dist');
  const apiDir = path.join(repoRoot, 'apps/api/dist/lambda');
  const missing = [
    path.join(webDir, 'index.html'),
    path.join(apiDir, 'index.mjs'),
    path.join(apiDir, 'bundle.json'),
  ].filter((file) => !existsSync(file));
  if (missing.length === 0) return { webDir, apiDir, placeholder: false };

  const list = missing.map((file) => `  ${path.relative(repoRoot, file)}`).join('\n');
  if (!allowPlaceholder) {
    throw new Error(`Build output is missing:\n${list}\nRun "npm run build" in the repository root first.`);
  }
  const stand = path.join(repoRoot, 'infra/placeholder');
  return { webDir: path.join(stand, 'web'), apiDir: path.join(stand, 'api'), placeholder: true };
}
