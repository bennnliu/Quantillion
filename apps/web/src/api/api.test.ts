import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ANSWER_TIMEOUT_MS, ApiClient, ApiError } from './client';
import { ServerClock } from './clock';
import { FakeServer } from './fake';
import { createHttpTransport, type Transport, type TransportResponse } from './transport';

/** Answers requests from a list and records their paths. */
function replies(...list: TransportResponse[]) {
  const paths: string[] = [];
  const transport: Transport = {
    async request(req) {
      paths.push(req.path);
      return list.shift() ?? { status: 500, body: undefined };
    },
  };
  return { transport, paths };
}

const failure = (status: number, code: string): TransportResponse => ({
  status,
  body: { error: { code, message: code }, serverNow: 1 },
});

describe('ServerClock', () => {
  it('uses the sample with the smallest round trip', () => {
    let local = 1_000;
    const clock = new ServerClock(() => local);
    clock.add(0, 400, 5_200); // offset 5000, slow
    clock.add(500, 520, 5_610); // offset 5100, fast
    clock.add(600, 900, 6_000); // offset 5250, slow
    expect(clock.offset).toBe(5_100);
    local = 2_000;
    expect(clock.now()).toBe(7_100);
  });

  it('does not let a quick wrong reply outlive the honest ones after it', () => {
    const clock = new ServerClock(() => 0);
    clock.add(0, 2, 90_000_000);
    clock.add(100, 180, 5_140);
    expect(clock.offset).toBe(5_000);
  });

  it('forgets samples older than the last five and ignores broken ones', () => {
    const clock = new ServerClock(() => 0);
    clock.add(0, 2, 101);
    clock.add(10, 5, 999);
    expect(clock.offset).toBe(100);
    for (let i = 0; i < 5; i++) clock.add(0, 20, 210);
    expect(clock.offset).toBe(200);
  });
});

describe('ServerClock on the device', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 1_000_000 });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([600_000, -600_000])('does not follow a change of the device time by %i ms', (step) => {
    const clock = new ServerClock();
    clock.add(clock.local(), clock.local(), 5_000_000);
    vi.advanceTimersByTime(1_000);
    vi.setSystemTime(Date.now() + step);
    expect(clock.now()).toBe(5_001_000);
    expect(clock.check()).toBe(true);
    clock.add(clock.local(), clock.local(), 5_001_000);
    expect(clock.check()).toBe(false);
    expect(clock.now()).toBe(5_001_000);
  });

  it('distrusts replies to requests from before a sleep, and drops the old samples after it', () => {
    const clock = new ServerClock();
    clock.add(clock.local(), clock.local(), 5_000_000);
    const before = clock.local();
    // Asleep for an hour: the steady clock stood still, Date did not.
    vi.advanceTimersByTime(10);
    vi.setSystemTime(Date.now() + 3_600_000);
    clock.add(before, clock.local(), 5_000_005);
    expect(clock.check()).toBe(true);
    clock.add(clock.local(), clock.local(), 8_600_010);
    expect(clock.now()).toBe(8_600_010);
  });
});

describe('createHttpTransport', () => {
  it('sends the CSRF header and JSON, and survives a body that is not JSON', async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response('<h1>Blocked</h1>', { status: 403 }));
    const { signal } = new AbortController();
    const res = await createHttpTransport({ fetch }).request({ method: 'POST', path: '/runs', body: { a: 1 }, signal });
    expect(res).toEqual({ status: 403, body: undefined });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('/api/runs');
    expect(init.headers).toMatchObject({ 'x-quantillion': '1', 'content-type': 'application/json' });
    expect(init.body).toBe('{"a":1}');
  });
});

describe('ApiClient', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens a session once on 401 and repeats the request', async () => {
    const { transport, paths } = replies(
      failure(401, 'NO_SESSION'),
      { status: 200, body: { serverNow: 1 } },
      { status: 200, body: { runId: 'x', serverNow: 1 } },
    );
    await expect(new ApiClient(transport).getRun('x')).resolves.toMatchObject({ runId: 'x' });
    expect(paths).toEqual(['/runs/x', '/session', '/runs/x']);
  });

  it('gives up after the second 401', async () => {
    const { transport, paths } = replies(
      failure(401, 'NO_SESSION'),
      { status: 200, body: { serverNow: 1 } },
      failure(401, 'NO_SESSION'),
    );
    await expect(new ApiClient(transport).getRun('x')).rejects.toMatchObject({ code: 'NO_SESSION' });
    expect(paths).toHaveLength(3);
  });

  it.each([
    [{ status: 429, body: undefined }, 'RATE_LIMITED', false],
    [{ status: 403, body: undefined }, 'RATE_LIMITED', false],
    [failure(403, 'FORBIDDEN'), 'FORBIDDEN', false],
    [failure(409, 'CONFLICT'), 'CONFLICT', true],
    [failure(500, 'INTERNAL'), 'INTERNAL', true],
    [failure(500, 'toString'), 'BAD_RESPONSE', true],
    [{ status: 200, body: undefined }, 'BAD_RESPONSE', true],
  ] as [TransportResponse, string, boolean][])('maps %j to %s', async (res, code, transient) => {
    const err = await new ApiClient(replies(res).transport).session().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ code, transient });
  });

  it('carries the snapshot of a round conflict', async () => {
    const server = new FakeServer({ done: ['rare'] });
    const client = new ApiClient(server);
    const { daily } = await client.session();
    const err = await client.startRound(daily!.runId, 4).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'ROUND_NOT_AVAILABLE', run: { roundIndex: 1 } });
  });

  it('times out an answer after 4 s and aborts the request', async () => {
    const server = new FakeServer({ fault: () => 'hang' });
    const result = new ApiClient(server).answer('r', 0, { text: 'a', attemptId: 'attempt-1' }).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(ANSWER_TIMEOUT_MS);
    expect(await result).toMatchObject({ code: 'TIMEOUT', transient: true });
    expect(server.requests[0]!.signal.aborted).toBe(true);
  });

  it('reports a lost connection', async () => {
    const client = new ApiClient(new FakeServer({ fault: () => 'network' }));
    await expect(client.session()).rejects.toMatchObject({ code: 'NETWORK' });
  });
});
