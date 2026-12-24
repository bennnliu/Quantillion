import { type ApiErrorBody, ERROR_CODES, type ErrorCode, type RunSnapshot } from '@quantillion/shared';
import type { Context } from 'hono';

/** An error the client is told about. Anything else that is thrown becomes a plain 500. */
export class ApiFault extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    /** Current state, so that the client can redraw after a round conflict. */
    readonly run?: RunSnapshot,
  ) {
    super(message);
    this.name = 'ApiFault';
  }
}

export function errorResponse(c: Context, fault: ApiFault, now: number): Response {
  const body: ApiErrorBody = {
    error: { code: fault.code, message: fault.message },
    ...(fault.run && { run: fault.run }),
    serverNow: now,
  };
  return c.json(body, ERROR_CODES[fault.code]);
}
