import { API_BASE, CSRF_HEADER } from '@quantillion/shared';

export interface TransportRequest {
  method: 'GET' | 'POST';
  /** Path below the API base, for example "/runs". */
  path: string;
  body?: unknown;
  signal: AbortSignal;
}

export interface TransportResponse {
  status: number;
  /** Parsed JSON, or undefined when the body is not JSON (an edge error page, for example). */
  body: unknown;
}

/** Carries one request. Rejects only when no response arrived. */
export interface Transport {
  request(req: TransportRequest): Promise<TransportResponse>;
}

export interface HttpTransportOptions {
  base?: string;
  /** The standalone build passes the in-page API here. */
  fetch?: (url: string, init: RequestInit) => Response | Promise<Response>;
}

export function createHttpTransport(options: HttpTransportOptions = {}): Transport {
  const base = options.base ?? API_BASE;
  const send = options.fetch ?? ((url: string, init: RequestInit) => fetch(url, init));
  return {
    async request({ method, path, body, signal }) {
      const headers: Record<string, string> = { accept: 'application/json', [CSRF_HEADER]: '1' };
      const init: RequestInit = { method, headers, signal, credentials: 'same-origin', cache: 'no-store' };
      if (method === 'POST') {
        headers['content-type'] = 'application/json';
        init.body = JSON.stringify(body ?? {});
      }
      const res = await send(base + path, init);
      const text = await res.text();
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        json = undefined;
      }
      return { status: res.status, body: json };
    },
  };
}
