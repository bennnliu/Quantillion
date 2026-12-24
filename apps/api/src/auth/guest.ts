import { COOKIE_MAX_AGE_S, COOKIE_NAME } from '@quantillion/shared';
import type { Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import type { AppDeps } from '../app';
import { ApiFault } from '../http/errors';
import { createCookieSigner } from './cookie';

const REISSUE_AFTER_S = 30 * 24 * 60 * 60;
const LOCAL_GUEST = 'local';

export interface Guests {
  /** The caller's guest id. Throws NO_SESSION without a valid cookie. */
  require(c: Context): Promise<string>;
  /** Session route: finds the guest or mints one, and refreshes an old cookie. */
  ensure(c: Context): Promise<{ guestId: string; isNew: boolean }>;
}

export function createGuests({ config, now, newId }: AppDeps): Guests {
  if (config.standalone) {
    return {
      require: async () => LOCAL_GUEST,
      ensure: async () => ({ guestId: LOCAL_GUEST, isNew: false }),
    };
  }
  const signer = createCookieSigner(config.cookieSecret);
  const read = async (c: Context) => {
    const value = getCookie(c, COOKIE_NAME);
    return value ? signer.verify(value) : null;
  };
  const issue = async (c: Context, guestId: string, issuedAt: number) =>
    setCookie(c, COOKIE_NAME, await signer.sign({ guestId, issuedAt }), {
      path: '/',
      httpOnly: true,
      sameSite: 'Lax',
      maxAge: COOKIE_MAX_AGE_S,
      secure: config.secureCookie,
    });

  return {
    async require(c) {
      const token = await read(c);
      if (!token) throw new ApiFault('NO_SESSION', 'No session. Load the session first.');
      return token.guestId;
    },
    async ensure(c) {
      const seconds = Math.floor(now() / 1000);
      const token = await read(c);
      const guestId = token?.guestId ?? newId(16);
      if (!token || seconds - token.issuedAt > REISSUE_AFTER_S) await issue(c, guestId, seconds);
      return { guestId, isNew: !token };
    },
  };
}
