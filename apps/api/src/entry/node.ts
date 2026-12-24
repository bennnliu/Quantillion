/** Node entry: one process serves the API and, when it has been built, the web app. Used by npm run dev and npm start. */
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { loadBundle, loadFixtureBundle } from '@quantillion/content/load';
import { createApp } from '../app';
import { readPort, readTestSettings } from '../config';
import { MemoryStore } from '../store/memory';
import { createDeps, log } from './runtime';
import { createServerWithHeaders, createWebServer } from './web';

const env = process.env;

async function start() {
  const port = readPort(env);
  const test = readTestSettings(env);
  let offsetMs = 0;
  const deps = await createDeps({
    env,
    bundle: test.fixtures ? loadFixtureBundle() : loadBundle(),
    run: test.run,
    now: () => Date.now() + offsetMs,
  });

  let api = createApp(deps);
  const hooks = {
    setClockOffset: (ms: number) => {
      offsetMs = ms;
    },
    reset: () => {
      if (deps.store instanceof MemoryStore) deps.store.clear();
      // A new app, so that no cached figures survive.
      api = createApp(deps);
    },
  };
  const app = createWebServer({
    api: (request) => api.fetch(request),
    webRoot: fileURLToPath(new URL('../../../web/dist', import.meta.url)),
    hooks: test.hooks ? hooks : null,
  });

  const server = serve({ fetch: app.fetch, port, createServer: createServerWithHeaders }, (info) => {
    console.log(
      `Quantillion is running at http://localhost:${info.port} (${env.Q_TABLE ? 'DynamoDB' : 'memory'} store)`,
    );
  });
  server.on('error', (error: NodeJS.ErrnoException) => {
    fail(error.code === 'EADDRINUSE' ? new Error(`Port ${port} is already in use. Set PORT to another one.`) : error);
  });
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      server.close(() => process.exit(0));
      // Do not wait for ever for a slow client.
      setTimeout(() => process.exit(0), 3000).unref();
    });
  }
}

function fail(error: unknown): never {
  log({ evt: 'startup_failed', error: error instanceof Error ? error.message : String(error) });
  process.exit(1);
}

start().catch(fail);
