// npm start: one Node process serves the built web app and the API on :8080 (PORT overrides).
// Run `npm run build` first. Works the same on Windows and Linux.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const required = ['apps/web/dist/index.html'];
if (process.env.Q_FIXTURES !== '1') required.push('packages/content/dist/bundle.json');

const missing = required.filter((file) => !existsSync(path.join(root, file)));
if (missing.length > 0) {
  console.error(`Missing ${missing.join(', ')}. Run "npm run build" first.`);
  process.exit(1);
}

const server = spawn(process.execPath, ['--import', 'tsx', 'apps/api/src/entry/node.ts'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, PORT: process.env.PORT || '8080' },
});

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal));
server.on('error', (error) => {
  console.error(error);
  process.exit(1);
});
server.on('exit', (code) => process.exit(code ?? 0));
