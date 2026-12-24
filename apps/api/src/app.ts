/**
 * The game API. The same code runs under Node, in AWS Lambda and inside the page (standalone build), so nothing
 * here or below may use Node modules: only web standards.
 */
import type { ContentRepo } from '@quantillion/content';
import type { RunConfig } from '@quantillion/shared';
import { API_BASE } from '@quantillion/shared';
import { Hono } from 'hono';
import { createGuests } from './auth/guest';
import { ApiFault, errorResponse } from './http/errors';
import { requireClient } from './http/guards';
import { healthRoute } from './routes/health';
import { roundRoutes } from './routes/rounds';
import { runRoutes } from './routes/runs';
import { createService } from './routes/service';
import { sessionRoute } from './routes/session';
import type { Store } from './store/types';

export { randomId } from './auth/ids';
export { DEFAULT_RUN_CONFIG } from './config';

export interface AppDeps {
  store: Store;
  content: ContentRepo;
  now: () => number;
  random: () => number;
  newId: (bytes?: number) => string;
  config: RunConfig & {
    cookieSecret: string;
    originVerify: string | null;
    secureCookie: boolean;
    /**
     * In-page build only: one local guest, no cookies. Browsers drop Cookie and Set-Cookie from the Request and
     * Response objects a page creates, so a cookie could not travel between the page and the API anyway.
     */
    standalone: boolean;
    version: string;
  };
  log: (event: Record<string, unknown>) => void;
}

export function createApp(deps: AppDeps): Hono {
  const service = createService(deps);
  const guests = createGuests(deps);
  const client = requireClient(deps.config.originVerify);

  const api = new Hono();
  api.route('/', healthRoute(deps));
  // Per path rather than for everything, so that an unknown route is a 404 with or without the headers.
  for (const path of ['/session', '/runs', '/runs/*']) api.use(path, client);
  api.route('/', sessionRoute(deps, service, guests));
  api.route('/', runRoutes(deps, service, guests));
  api.route('/', roundRoutes(deps, service, guests));

  const app = new Hono();
  app.use('*', async (c, next) => {
    await next();
    c.header('cache-control', 'no-store');
    c.header('content-type', 'application/json; charset=utf-8');
    c.header('x-content-type-options', 'nosniff');
  });
  app.route(API_BASE, api);
  app.notFound((c) => errorResponse(c, new ApiFault('NOT_FOUND', 'There is nothing here.'), deps.now()));
  app.onError((error, c) => {
    if (error instanceof ApiFault) return errorResponse(c, error, deps.now());
    deps.log({ evt: 'error', method: c.req.method, path: c.req.path, error: error.name, stack: error.stack });
    return errorResponse(c, new ApiFault('INTERNAL', 'Something went wrong on our side.'), deps.now());
  });
  return app;
}
