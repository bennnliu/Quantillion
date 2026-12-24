/** The app in its three shapes: a Node server, an AWS Lambda bundle and a browser bundle. */
import { type ChildProcess, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { type AddressInfo, connect } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadFixtureBundle } from '@quantillion/content/load';
import type { SessionResponse } from '@quantillion/shared';
import { build } from 'esbuild';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { CONTENT_SECURITY_POLICY } from '../../../infra/lib/edge/headers';
import { createWebServer } from '../src/entry/web';
import { ROOT } from './bundles';
import { startDynalite } from './dynalite';
import { SECRET } from './harness';

const dir = mkdtempSync(path.join(tmpdir(), 'q-api-entry-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('web server', () => {
  const webRoot = path.join(dir, 'web files');
  const files = { 'index.html': '<!doctype html><title>Q</title>', 'robots.txt': 'x', 'assets/app-1a2b.js': 'let a' };
  mkdirSync(path.join(webRoot, 'assets'), { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(webRoot, name), text);
  writeFileSync(path.join(dir, 'outside.txt'), 'outside');
  const web = createWebServer({ api: () => Response.json({ api: true }), webRoot, hooks: null });
  const get = (url: string, init?: RequestInit) => web.request(url, init);

  it('serves files with cache and security headers', async () => {
    for (const [url, type, cache] of [
      ['/', 'text/html; charset=utf-8', 'no-cache'],
      ['/index.html', 'text/html; charset=utf-8', 'no-cache'],
      ['/robots.txt', 'text/plain; charset=utf-8', 'no-cache'],
      ['/assets/app-1a2b.js', 'text/javascript; charset=utf-8', 'public, max-age=31536000, immutable'],
    ] as const) {
      const res = await get(url);
      expect([res.status, res.headers.get('content-type'), res.headers.get('cache-control')], url).toEqual([
        200,
        type,
        cache,
      ]);
      expect(res.headers.get('content-security-policy')).toBe(CONTENT_SECURITY_POLICY);
      expect(res.headers.get('strict-transport-security')).toBe('max-age=31536000');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('x-frame-options')).toBe('DENY');
      expect(res.headers.get('referrer-policy')).toBe('same-origin');
    }
    expect((await get('/', { method: 'HEAD' })).status).toBe(200);
  });

  it('opens the app for other page addresses and keeps missing files a 404', async () => {
    for (const url of ['/play', '/some/deep/link?x=1']) {
      const res = await get(url);
      expect(await res.text(), url).toBe(files['index.html']);
      expect(res.headers.get('cache-control')).toBe('no-cache');
    }
    for (const url of ['/assets/app-old.js', '/assets/nothing', '/favicon.ico', '/x.map']) {
      const res = await get(url);
      expect([res.status, res.headers.get('cache-control')], url).toEqual([404, 'no-store']);
      expect(res.headers.get('content-security-policy')).toBe(CONTENT_SECURITY_POLICY);
    }
    expect((await get('/', { method: 'POST' })).status).toBe(404);
  });

  it('compresses text for a browser that takes it', async () => {
    writeFileSync(path.join(webRoot, 'assets/big-1a2b.js'), 'let a;'.repeat(500));
    const res = await get('/assets/big-1a2b.js', { headers: { 'accept-encoding': 'gzip, deflate, br' } });
    expect(res.headers.get('content-encoding')).toBe('gzip');
    expect(res.headers.get('vary')).toContain('Accept-Encoding');
    expect((await res.arrayBuffer()).byteLength).toBeLessThan(200);
    expect((await get('/assets/big-1a2b.js')).headers.get('content-encoding')).toBeNull();
  });

  it('never leaves the web folder', async () => {
    for (const url of [
      '/../outside.txt',
      '/%2e%2e/outside.txt',
      '/..%2foutside.txt',
      '/..%5coutside.txt',
      '/%00.txt',
    ]) {
      expect(await (await get(url)).text(), url).not.toContain('outside');
    }
  });

  it('passes everything under /api to the API, with the security headers added', async () => {
    for (const url of ['/api', '/api/x', '/api/a/b']) {
      const res = await get(url, { method: 'POST' });
      expect(await res.json()).toEqual({ api: true });
      expect(res.headers.get('content-security-policy')).toBe(CONTENT_SECURITY_POLICY);
    }
  });

  it('runs without a web build', async () => {
    const bare = createWebServer({ api: () => Response.json({}), webRoot: path.join(dir, 'none'), hooks: null });
    expect((await bare.request('/')).status).toBe(404);
    expect((await bare.request('/api/x')).status).toBe(200);
  });
});

/** Status line and headers for a request line that fetch() would tidy up first. */
function raw(base: string, target: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(Number(new URL(base).port), 'localhost', () => {
      socket.write(`GET ${target} HTTP/1.1\r\nhost: localhost\r\nconnection: close\r\n\r\n`);
    });
    let text = '';
    socket.setEncoding('utf8').on('data', (chunk) => {
      text += chunk;
    });
    socket.on('end', () => resolve(text.split('\r\n\r\n')[0]!.toLowerCase())).on('error', reject);
  });
}

describe('Node entry', () => {
  let child: ChildProcess | undefined;
  afterEach(() => {
    child?.kill('SIGKILL');
  });

  /** Resolves with the base URL, or with the exit code and output if it stops. */
  function launch(env: Record<string, string>): Promise<{ url?: string; code?: number | null; output: string }> {
    const { NODE_ENV: _, ...inherited } = process.env;
    // As scripts/start.mjs does. The tsx command would add a process that outlives the test.
    child = spawn(process.execPath, ['--import', 'tsx', 'apps/api/src/entry/node.ts'], {
      cwd: ROOT,
      env: { ...inherited, PORT: '0', Q_FIXTURES: '', ...env },
    });
    let output = '';
    return new Promise((resolve) => {
      const read = (chunk: Buffer) => {
        output += chunk;
        const url = /http:\/\/localhost:\d+/.exec(output)?.[0];
        if (url) resolve({ url, output });
      };
      child!.stdout!.on('data', read);
      child!.stderr!.on('data', read);
      child!.on('exit', (code) => resolve({ code, output }));
    });
  }

  it('serves a game over HTTP, with working test hooks, and stops on SIGTERM', async () => {
    const { url, output } = await launch({
      Q_FIXTURES: '1',
      Q_TEST_HOOKS: '1',
      Q_ROUND_MS: '700',
      Q_COUNTDOWN_MS: '50',
    });
    expect(output).toContain('development cookie secret');
    let cookie = '';
    const call = async (path: string, body?: unknown) => {
      const res = await fetch(`${url}/api${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { 'x-quantillion': '1', cookie, ...(body ? { 'content-type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      cookie = res.headers.get('set-cookie')?.split(';')[0] ?? cookie;
      expect(res.headers.get('content-security-policy')).toBe(CONTENT_SECURITY_POLICY);
      return { status: res.status, body: await res.json() };
    };
    const session = (await call('/session')).body as SessionResponse;
    expect(session.config).toMatchObject({ roundMs: 700, countdownMs: 50 });
    const run = (await call('/runs', { mode: 'daily' })).body;
    await call(`/runs/${run.runId}/rounds/0/start`, {});
    const accepted = await call(`/runs/${run.runId}/rounds/0/answer`, { text: 'violet', attemptId: 'attempt-1' });
    expect(accepted.body).toMatchObject({ status: 'accepted', result: { answer: { display: 'Purple' }, profit: 300 } });
    expect((await call('/runs', { mode: 'daily', pad: 'x'.repeat(20_000) })).status).toBe(400);

    // The adapter refuses these before the app sees them.
    for (const target of ['/%2e%2e/%2e%2e/packages/content/dist/bundle.json', '/..\\..\\package.json', '//']) {
      const refused = await raw(url!, target);
      expect(refused, target).toContain(`content-security-policy: ${CONTENT_SECURITY_POLICY}`);
      expect(refused.match(/x-content-type-options: nosniff/g), target).toHaveLength(1);
    }

    expect((await call('/__test/clock', { offsetMs: 86_400_000 })).status).toBe(200);
    const tomorrow = (await call('/session')).body as SessionResponse;
    expect(tomorrow.day.sheetNo).toBe(session.day.sheetNo + 1);
    expect(tomorrow.daily).toBeNull();
    expect((await call('/__test/clock', { offsetMs: 'x' })).status).toBe(400);
    await call('/__test/clock', { offsetMs: 0 });
    expect(((await call('/session')).body as SessionResponse).daily).not.toBeNull();
    await call('/__test/reset', {});
    expect(((await call('/session')).body as SessionResponse).daily).toBeNull();

    if (process.platform !== 'win32') {
      const stopped = new Promise((resolve) => child!.on('exit', resolve));
      child!.kill('SIGTERM');
      expect(await stopped).toBe(0);
    }
  }, 30_000);

  it('has no hooks unless asked, and refuses them in production', async () => {
    const { url } = await launch({ Q_FIXTURES: '1' });
    expect((await fetch(`${url}/api/__test/reset`, { method: 'POST' })).status).toBe(404);
    child!.kill('SIGKILL');
    for (const name of ['Q_TEST_HOOKS', 'Q_FIXTURES']) {
      const refused = await launch({ NODE_ENV: 'production', Q_COOKIE_SECRET: SECRET, [name]: '1' });
      expect(refused).toMatchObject({ code: 1, output: expect.stringContaining('production') });
    }
  }, 30_000);
});

describe('Lambda bundle', () => {
  it('answers API Gateway events with DynamoDB and Secrets Manager behind it', async () => {
    const table = 'quantillion-lambda';
    const dynamo = await startDynalite(table);
    const secrets = createServer((_, res) => {
      res.setHeader('content-type', 'application/x-amz-json-1.1');
      res.end(JSON.stringify({ SecretString: JSON.stringify({ cookieSecret: SECRET, originVerify: 'cdn-secret' }) }));
    });
    await new Promise<void>((resolve) => secrets.listen(0, '127.0.0.1', resolve));
    const env = {
      NODE_ENV: 'production',
      Q_TABLE: table,
      Q_SECRET_ARN: 'arn:test',
      Q_VERSION: 'v-lambda',
      // Must have no effect here.
      Q_ROUND_MS: '1',
      Q_TEST_HOOKS: '1',
      AWS_REGION: 'us-east-1',
      AWS_ACCESS_KEY_ID: 'test',
      AWS_SECRET_ACCESS_KEY: 'test',
      AWS_ENDPOINT_URL_DYNAMODB: dynamo.endpoint,
      AWS_ENDPOINT_URL_SECRETS_MANAGER: `http://127.0.0.1:${(secrets.address() as AddressInfo).port}`,
    };
    const saved = { ...process.env };
    Object.assign(process.env, env);
    try {
      // The options of scripts/build-api.mjs, into a private folder.
      const outfile = path.join(dir, 'lambda', 'index.mjs');
      await build({
        absWorkingDir: ROOT,
        entryPoints: ['apps/api/src/entry/lambda.ts'],
        outfile,
        bundle: true,
        platform: 'node',
        target: 'node22',
        format: 'esm',
        minify: true,
        banner: {
          js: "import { createRequire } from 'node:module';const require = createRequire(import.meta.url);",
        },
        logLevel: 'error',
      });
      writeFileSync(path.join(dir, 'lambda', 'bundle.json'), JSON.stringify(loadFixtureBundle()));
      const { handler } = await import(/* @vite-ignore */ pathToFileURL(outfile).href);

      const invoke = (
        method: string,
        rawPath: string,
        options: { headers?: object; body?: unknown; cookies?: string[] } = {},
      ) =>
        handler(
          {
            version: '2.0',
            routeKey: 'ANY /api/{proxy+}',
            rawPath,
            rawQueryString: '',
            ...(options.cookies && { cookies: options.cookies }),
            headers: {
              host: 'api.example',
              'x-quantillion': '1',
              'x-origin-verify': 'cdn-secret',
              'content-type': 'application/json',
              ...options.headers,
            },
            requestContext: { http: { method, path: rawPath }, domainName: 'api.example', stage: '$default' },
            ...(options.body !== undefined && { body: JSON.stringify(options.body) }),
            isBase64Encoded: false,
          },
          {},
        );

      const health = await invoke('GET', '/api/health', { headers: { 'x-origin-verify': '' } });
      expect(JSON.parse(health.body)).toMatchObject({ ok: true, version: 'v-lambda', prompts: 7 });
      expect((await invoke('GET', '/api/session', { headers: { 'x-origin-verify': 'no' } })).statusCode).toBe(403);
      expect((await invoke('POST', '/api/__test/reset', { body: {} })).statusCode).toBe(404);

      const session = await invoke('GET', '/api/session');
      expect(session).toMatchObject({
        statusCode: 200,
        isBase64Encoded: false,
        headers: { 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8' },
        cookies: [expect.stringMatching(/^qid=.*Secure/)],
      });
      expect(JSON.parse(session.body).config.roundMs).toBe(25_000);
      const cookies = [session.cookies[0].split(';')[0]];
      const created = await invoke('POST', '/api/runs', { cookies, body: { mode: 'daily' } });
      expect(created.statusCode).toBe(201);
      const { runId } = JSON.parse(created.body);
      const started = await invoke('POST', `/api/runs/${runId}/rounds/0/start`, { cookies, body: {} });
      expect(JSON.parse(started.body).phase).toBe('countdown');
    } finally {
      for (const key of Object.keys(env)) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
      secrets.close();
      await dynamo.stop();
    }
  }, 60_000);
});

describe('browser bundle', () => {
  it('needs nothing from Node', async () => {
    const { metafile } = await build({
      absWorkingDir: ROOT,
      stdin: {
        contents: `export { createApp } from '@quantillion/api'; export { MemoryStore } from '@quantillion/api/store/memory';`,
        resolveDir: path.join(ROOT, 'apps/standalone'),
      },
      bundle: true,
      // Fails on any Node module.
      platform: 'browser',
      format: 'esm',
      write: false,
      metafile: true,
      logLevel: 'silent',
    });
    const inputs = Object.keys(metafile.inputs);
    expect(inputs).toContain('apps/api/src/app.ts');
    expect(inputs.filter((file) => /@aws-sdk|node-server|\/entry\//.test(file))).toEqual([]);
  });
});
