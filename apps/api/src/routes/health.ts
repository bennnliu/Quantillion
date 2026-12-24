import type { HealthResponse } from '@quantillion/shared';
import { Hono } from 'hono';
import type { AppDeps } from '../app';

export function healthRoute({ content, config, now }: AppDeps): Hono {
  return new Hono().get('/health', (c) =>
    c.json({
      ok: true,
      version: config.version,
      contentVersion: content.version,
      prompts: content.all().length,
      serverNow: now(),
    } satisfies HealthResponse),
  );
}
