import { CSRF_HEADER, ORIGIN_VERIFY_HEADER } from '@quantillion/shared';
import type { MiddlewareHandler } from 'hono';
import { safeEqual } from '../auth/ids';
import { ApiFault } from './errors';

/**
 * Lets through only our own page (a custom header, which another site cannot send without CORS) and, in production,
 * only requests that came through the CDN (a secret header it adds).
 */
export function requireClient(originVerify: string | null): MiddlewareHandler {
  return async (c, next) => {
    if (originVerify !== null && !safeEqual(c.req.header(ORIGIN_VERIFY_HEADER) ?? '', originVerify)) {
      throw new ApiFault('FORBIDDEN', 'Forbidden.');
    }
    if (c.req.header(CSRF_HEADER) !== '1') throw new ApiFault('FORBIDDEN', `Missing ${CSRF_HEADER} header.`);
    await next();
  };
}
