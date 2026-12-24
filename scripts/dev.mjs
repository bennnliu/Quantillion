// npm run dev: API (tsx watch, :8787, memory store) plus Vite (:5173, proxies /api).
// No shell and no .cmd shims, so the same code runs on Windows and Linux.
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(path.join(root, 'package.json'));

function bin(pkg, name = pkg) {
  const manifest = require.resolve(`${pkg}/package.json`);
  const { bin: entry } = JSON.parse(readFileSync(manifest, 'utf8'));
  return path.join(path.dirname(manifest), typeof entry === 'string' ? entry : entry[name]);
}

if (process.env.Q_FIXTURES !== '1') {
  const built = spawnSync(process.execPath, [bin('tsx'), 'packages/content/src/cli/build.ts'], {
    cwd: root,
    stdio: 'inherit',
  });
  if (built.status !== 0) process.exit(built.status ?? 1);
}

const children = [];
let stopping = false;

function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) {
    if (child.pid === undefined || child.exitCode !== null) continue;
    // Windows has no signals: kill the whole tree, or tsx watch leaves its server running.
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f']);
    else child.kill('SIGTERM');
  }
}

function run(args, cwd, env) {
  const child = spawn(process.execPath, args, { cwd, stdio: 'inherit', env: { ...process.env, ...env } });
  child.on('error', (error) => {
    console.error(error);
    stop(1);
  });
  child.on('exit', (code) => stop(code ?? 1));
  children.push(child);
}

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop(0));

run([bin('tsx'), 'watch', 'apps/api/src/entry/node.ts'], root, { PORT: '8787' });
run([bin('vite')], path.join(root, 'apps', 'web'), {});
