/** What the Node process adds around the API: the built web app, security headers and the test hooks. */
import { existsSync } from 'node:fs';
import { createServer, type RequestListener, type ServerOptions } from 'node:http';
import path from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { API_BASE } from '@quantillion/shared';
import { Hono } from 'hono';
import { compress } from 'hono/compress';

/** The same policy as CloudFront sends (infra/lib/edge/headers.ts). */
export const SECURITY_HEADERS = {
  'content-security-policy': [
    "default-src 'self'",
    "script-src 'self' https://static.cloudflareinsights.com/beacon.min.js",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self' https://cloudflareinsights.com/cdn-cgi/rum",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; '),
  // Browsers ignore this one on plain http.
  'strict-transport-security': `max-age=${365 * 24 * 60 * 60}`,
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'same-origin',
} as const;

/** For serve(): the adapter answers a malformed address by itself, before the app could add the headers. */
export const createServerWithHeaders = ((options: ServerOptions, listener: RequestListener) =>
  createServer(options, (req, res) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
    listener(req, res);
  })) as typeof createServer;

export interface TestHooks {
  setClockOffset(ms: number): void;
  reset(): void;
}

export interface WebOptions {
  api: (request: Request) => Response | Promise<Response>;
  /** Absolute path of the built web app (apps/web/dist). */
  webRoot: string;
  hooks: TestHooks | null;
}

export function createWebServer({ api, webRoot, hooks }: WebOptions): Hono {
  const app = new Hono();
  app.use('*', async (c, next) => {
    await next();
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) c.header(name, value);
  });
  // What CloudFront does in AWS: text goes over the wire compressed.
  app.use('*', compress());
  if (hooks) app.route(`${API_BASE}/__test`, hookRoutes(hooks));
  app.all(API_BASE, (c) => api(c.req.raw));
  app.all(`${API_BASE}/*`, (c) => api(c.req.raw));

  if (existsSync(path.join(webRoot, 'index.html'))) {
    app.use(
      '*',
      serveStatic({
        root: webRoot,
        // Decided by URL: the file path has backslashes on Windows.
        onFound: (_file, c) =>
          c.header('cache-control', isHashed(c.req.path) ? 'public, max-age=31536000, immutable' : 'no-cache'),
      }),
    );
    // Any other page address opens the app. A missing file stays a 404, or a browser would run HTML as a script.
    const page = serveStatic({
      root: webRoot,
      path: 'index.html',
      onFound: (_file, c) => c.header('cache-control', 'no-cache'),
    });
    app.use('*', (c, next) => (isPage(c.req.path) ? page(c, next) : next()));
  }
  app.notFound((c) => {
    c.header('cache-control', 'no-store');
    return c.text('Not found', 404);
  });
  return app;
}

const isHashed = (url: string) => url.startsWith('/assets/');
const isPage = (url: string) => !isHashed(url) && !/\.[^/]*$/.test(url);

function hookRoutes(hooks: TestHooks): Hono {
  return new Hono()
    .post('/clock', async (c) => {
      const body = (await c.req.json().catch(() => null)) as { offsetMs?: unknown } | null;
      const offsetMs = body?.offsetMs;
      if (typeof offsetMs !== 'number' || !Number.isFinite(offsetMs)) return c.json({ ok: false }, 400);
      hooks.setClockOffset(offsetMs);
      return c.json({ ok: true, offsetMs });
    })
    .post('/reset', (c) => {
      hooks.reset();
      return c.json({ ok: true });
    });
}
