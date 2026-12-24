import {
  type AnswerRequest,
  type AnswerResponse,
  type ApiErrorBody,
  ERROR_CODES,
  type ErrorCode,
  type RunMode,
  type RunSnapshot,
  type SessionResponse,
  type SheetResponse,
} from '@quantillion/shared';
import { ServerClock } from './clock';
import type { Transport, TransportRequest, TransportResponse } from './transport';

/** NETWORK: no response. TIMEOUT: none in time. BAD_RESPONSE: a response that is not from the API. */
export type ApiErrorCode = ErrorCode | 'NETWORK' | 'TIMEOUT' | 'BAD_RESPONSE';

export class ApiError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    message: string,
    /** Snapshot sent with a round conflict: redraw from it. */
    readonly run: RunSnapshot | null = null,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** Worth sending again unchanged. RATE_LIMITED is left out: the player is told to wait. */
  get transient(): boolean {
    return ['NETWORK', 'TIMEOUT', 'BAD_RESPONSE', 'CONFLICT', 'INTERNAL', 'UNAVAILABLE'].includes(this.code);
  }
}

export const ANSWER_TIMEOUT_MS = 4_000;
export const REQUEST_TIMEOUT_MS = 8_000;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

function toError(res: TransportResponse): ApiError {
  if (isObject(res.body) && isObject(res.body.error)) {
    const { error, run } = res.body as unknown as ApiErrorBody;
    if (Object.hasOwn(ERROR_CODES, error.code)) return new ApiError(error.code, error.message, run ?? null);
  }
  // The API always answers with JSON errors, so this came from the edge in front of it.
  if (res.status === 429 || res.status === 403) return new ApiError('RATE_LIMITED', 'Too many requests');
  return new ApiError('BAD_RESPONSE', `Unexpected response (${res.status})`);
}

export class ApiClient {
  readonly clock: ServerClock;

  constructor(
    private readonly transport: Transport,
    /** Replaces the device clocks (tests, lab). */
    localNow?: () => number,
    private readonly noTimeouts = false,
  ) {
    this.clock = new ServerClock(localNow);
  }

  /** The smallest request there is. Its reply carries the server time, like every other. */
  syncClock(): Promise<unknown> {
    return this.send('GET', '/health', undefined, ANSWER_TIMEOUT_MS);
  }

  session(): Promise<SessionResponse> {
    return this.send('GET', '/session', undefined, REQUEST_TIMEOUT_MS);
  }

  createRun(mode: RunMode): Promise<RunSnapshot> {
    return this.authed('POST', '/runs', { mode });
  }

  getRun(runId: string): Promise<RunSnapshot> {
    return this.authed('GET', `/runs/${runId}`);
  }

  startRound(runId: string, n: number): Promise<RunSnapshot> {
    return this.authed('POST', `/runs/${runId}/rounds/${n}/start`, {});
  }

  answer(runId: string, n: number, req: AnswerRequest): Promise<AnswerResponse> {
    return this.authed('POST', `/runs/${runId}/rounds/${n}/answer`, req, ANSWER_TIMEOUT_MS);
  }

  closeRound(runId: string, n: number): Promise<RunSnapshot> {
    return this.authed('POST', `/runs/${runId}/rounds/${n}/close`, {}, ANSWER_TIMEOUT_MS);
  }

  sheet(runId: string, n: number): Promise<SheetResponse> {
    return this.authed('GET', `/runs/${runId}/rounds/${n}/sheet`);
  }

  /** On 401: one session call (which sets the cookie), then the same request once more. */
  private async authed<T>(
    method: TransportRequest['method'],
    path: string,
    body?: unknown,
    timeoutMs = REQUEST_TIMEOUT_MS,
  ): Promise<T> {
    try {
      return await this.send<T>(method, path, body, timeoutMs);
    } catch (err) {
      if (!(err instanceof ApiError) || err.code !== 'NO_SESSION') throw err;
      await this.session();
      return this.send<T>(method, path, body, timeoutMs);
    }
  }

  private async send<T>(
    method: TransportRequest['method'],
    path: string,
    body: unknown,
    timeoutMs: number,
  ): Promise<T> {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sentAt = this.clock.local();
    let res: TransportResponse;
    try {
      res = await Promise.race([
        this.transport.request({ method, path, body, signal: abort.signal }),
        new Promise<never>((_, reject) => {
          if (this.noTimeouts) return;
          timer = setTimeout(() => {
            reject(new ApiError('TIMEOUT', 'No response in time'));
            abort.abort();
          }, timeoutMs);
        }),
      ]);
    } catch (err) {
      throw err instanceof ApiError ? err : new ApiError('NETWORK', 'No connection');
    } finally {
      clearTimeout(timer);
    }
    if (isObject(res.body) && typeof res.body.serverNow === 'number') {
      this.clock.add(sentAt, this.clock.local(), res.body.serverNow);
    }
    if (res.status < 200 || res.status > 299) throw toError(res);
    if (!isObject(res.body)) throw new ApiError('BAD_RESPONSE', 'Unexpected response');
    return res.body as T;
  }
}
