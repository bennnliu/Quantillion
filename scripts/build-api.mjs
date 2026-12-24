// Bundles the Lambda entry to apps/api/dist/lambda/index.mjs (handler "index.handler"),
// with the content bundle beside it. Run `npm run content:build` first (`npm run build` does).
import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const entry = path.join(root, 'apps/api/src/entry/lambda.ts');
const content = path.join(root, 'packages/content/dist/bundle.json');
const outdir = path.join(root, 'apps/api/dist/lambda');

for (const file of [entry, content]) {
  if (!existsSync(file)) {
    console.error(`build-api: missing ${path.relative(root, file)}`);
    process.exit(1);
  }
}

rmSync(outdir, { recursive: true, force: true });
mkdirSync(outdir, { recursive: true });

await build({
  absWorkingDir: root,
  entryPoints: [entry],
  outfile: path.join(outdir, 'index.mjs'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  minify: true,
  sourcemap: false,
  legalComments: 'none',
  // Some dependencies are CommonJS and call require() for Node built-ins.
  banner: { js: "import { createRequire } from 'node:module';const require = createRequire(import.meta.url);" },
  logLevel: 'info',
});

copyFileSync(content, path.join(outdir, 'bundle.json'));
