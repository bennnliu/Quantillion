import { RoundIndexSchema, RunIdSchema } from '@quantillion/shared';
import type { Context } from 'hono';
import { z } from 'zod';
import { ApiFault } from './errors';

const MAX_BODY_BYTES = 1024;

export const EmptyBodySchema = z.object({}).strict();

/** Reads a JSON body of at most 1 KB and checks it. Every problem is a BAD_REQUEST. */
export async function readBody<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
  const type = c.req.header('content-type')?.split(';')[0]?.trim().toLowerCase();
  if (type !== 'application/json') throw new ApiFault('BAD_REQUEST', 'Send JSON (content-type: application/json).');
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await readBytes(c.req.raw.body)));
  } catch (error) {
    if (error instanceof ApiFault) throw error;
    throw new ApiFault('BAD_REQUEST', 'The request body is not valid JSON.');
  }
  return check(schema, value);
}

export const runIdParam = (c: Context): string => check(RunIdSchema, c.req.param('runId'));
/** One digit as written: the schema alone would also read "%20", "0x0" and "+0" as 0. */
export const roundParam = (c: Context): number => {
  const n = c.req.param('n') ?? '';
  if (!/^\d$/.test(n)) throw new ApiFault('BAD_REQUEST', 'Invalid request: the round is a number from 0 to 6.');
  return check(RoundIndexSchema, n);
};

function check<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  const where = issue?.path.join('.');
  throw new ApiFault('BAD_REQUEST', `Invalid request${where ? ` (${where})` : ''}: ${issue?.message ?? 'bad value'}.`);
}

/** Counts what really arrives: a content-length header may be missing or wrong. */
async function readBytes(body: ReadableStream<Uint8Array> | null): Promise<Uint8Array> {
  const bytes = new Uint8Array(MAX_BODY_BYTES);
  let size = 0;
  if (body) {
    const reader = body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.length > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new ApiFault('BAD_REQUEST', `The request body is larger than ${MAX_BODY_BYTES} bytes.`);
      }
      bytes.set(value, size);
      size += value.length;
    }
  }
  return bytes.subarray(0, size);
}
