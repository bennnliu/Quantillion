import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SHEET_EPOCH_DAY } from '../../packages/shared/src/constants';

export const ROOT = fileURLToPath(new URL('../..', import.meta.url));
export const BASE_PORT = Number(process.env.E2E_PORT) || 8090;

export const PINNED_SHEET = 23;
/** Midday in New York on Sheet No. 23. Tests never run near midnight, whatever the real time or the launch day is. */
export const PINNED_NOW = Date.parse(`${SHEET_EPOCH_DAY}T17:00:00Z`) + (PINNED_SHEET - 1) * 86_400_000;

export interface ServerOptions {
  roundMs: number;
  countdownMs: number;
  /** true: the seven small test prompts. false: the real question bank (packages/content/dist/bundle.json). */
  fixtures: boolean;
}

export interface GameServer {
  url: string;
  /** Sets the server clock to this moment; it runs on from there. */
  setClock(epochMs: number): Promise<void>;
  stop(): Promise<void>;
}

/** Starts the process behind `npm start` and waits until it listens. */
export async function spawnServer(port: number, env: Record<string, string>): Promise<GameServer> {
  if (!existsSync(path.join(ROOT, 'apps/web/dist/index.html')))
    throw new Error('The web app is not built. Run "npm run build" first.');
  // Not through scripts/start.mjs: on Windows, killing that script would leave the server itself running.
  const child = spawn(process.execPath, ['--import', 'tsx', 'apps/api/src/entry/node.ts'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, Q_TABLE: '', Q_SECRET_ARN: '', ...env, PORT: String(port) },
  });
  await listening(child, port);
  const url = `http://127.0.0.1:${port}`;
  return {
    url,
    async setClock(epochMs) {
      const res = await fetch(`${url}/api/__test/clock`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ offsetMs: epochMs - Date.now() }),
      });
      if (!res.ok) throw new Error(`The clock hook answered ${res.status}.`);
    },
    async stop() {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const gone = new Promise((resolve) => child.once('exit', resolve));
      // The store is in memory: there is nothing to save.
      child.kill('SIGKILL');
      await gone;
    },
  };
}

export function startTestServer(port: number, options: ServerOptions): Promise<GameServer> {
  return spawnServer(port, {
    NODE_ENV: 'test',
    Q_SECURE_COOKIE: 'false',
    Q_TEST_HOOKS: '1',
    Q_FIXTURES: options.fixtures ? '1' : '0',
    Q_ROUND_MS: String(options.roundMs),
    Q_COUNTDOWN_MS: String(options.countdownMs),
  });
}

function listening(child: ChildProcess, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    let output = '';
    const fail = (why: string) => {
      clearTimeout(timer);
      child.kill('SIGKILL');
      reject(new Error(`The server on port ${port} ${why}.\n${output}`));
    };
    const timer = setTimeout(() => fail('did not start within 40 s'), 40_000);
    const read = (chunk: Buffer) => {
      output = (output + chunk).slice(-4000);
      if (!output.includes('Quantillion is running at')) return;
      clearTimeout(timer);
      resolve();
    };
    child.stdout?.on('data', read);
    child.stderr?.on('data', read);
    child.once('exit', (code) => fail(`exited with code ${code}`));
    child.once('error', (error) => fail(error.message));
  });
}
