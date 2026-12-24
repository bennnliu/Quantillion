/** The guest cookie value: v1.<gid>.<iat>.<sig> (PLAN-types.md §7). */
import { base64url, safeEqual } from './ids';

const VALUE = /^(v1\.([A-Za-z0-9_-]{22})\.([0-9a-z]{1,9}))\.([A-Za-z0-9_-]{22})$/;
const SIGNATURE_LENGTH = 22;

export interface GuestToken {
  guestId: string;
  /** Epoch seconds. */
  issuedAt: number;
}

export interface CookieSigner {
  sign(token: GuestToken): Promise<string>;
  /** null unless the value is well formed and signed with the current or the previous secret. */
  verify(value: string): Promise<GuestToken | null>;
}

/** `secrets` is "current" or "current,previous". The first signs, all verify. */
export function createCookieSigner(secrets: string): CookieSigner {
  const encoder = new TextEncoder();
  // Imported on first use: the in-page build never signs, and crypto.subtle may be missing there.
  let imported: Promise<CryptoKey[]> | undefined;
  const keys = () => {
    imported ??= Promise.all(
      secrets
        .split(',')
        .map((secret) =>
          crypto.subtle.importKey('raw', encoder.encode(secret.trim()), { name: 'HMAC', hash: 'SHA-256' }, false, [
            'sign',
          ]),
        ),
    );
    return imported;
  };
  const signature = async (key: CryptoKey, payload: string) => {
    const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
    return base64url(new Uint8Array(mac)).slice(0, SIGNATURE_LENGTH);
  };

  return {
    async sign({ guestId, issuedAt }) {
      const payload = `v1.${guestId}.${issuedAt.toString(36)}`;
      return `${payload}.${await signature((await keys())[0]!, payload)}`;
    },
    async verify(value) {
      const [, payload, guestId, issuedAt, given] = VALUE.exec(value) ?? [];
      if (!payload || !guestId || !issuedAt || !given) return null;
      for (const key of await keys()) {
        if (safeEqual(await signature(key, payload), given)) {
          return { guestId, issuedAt: Number.parseInt(issuedAt, 36) };
        }
      }
      return null;
    },
  };
}
