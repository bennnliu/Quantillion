/** Who may call the API, and what it does with bad input. None of this depends on the content. */
import { loadFixtureBundle } from '@quantillion/content/load';
import { ERROR_CODES, type ErrorCode } from '@quantillion/shared';
import { describe, expect, it } from 'vitest';
import { createCookieSigner } from '../src/auth/cookie';
import { MemoryStore } from '../src/store/memory';
import { createWorld, NOON, newPlayer, openRound, type Reply, SECRET, timeOut } from './harness';

const bundle = loadFixtureBundle();

function expectError(reply: Reply, code: ErrorCode): void {
  expect(reply.body).toEqual({
    error: { code, message: expect.any(String) },
    serverNow: expect.any(Number),
  });
  expect(reply.status).toBe(ERROR_CODES[code]);
}

describe('client checks', () => {
  it('refuses calls without the custom header, except health', async () => {
    const w = createWorld(bundle);
    const { guest, runId } = await newPlayer(w);
    const bare = { 'x-quantillion': '' };
    for (const [method, path] of [
      ['GET', '/session'],
      ['POST', '/runs'],
      ['GET', `/runs/${runId}`],
      ['POST', `/runs/${runId}/rounds/0/start`],
      ['GET', `/runs/${runId}/rounds/0/sheet`],
    ] as const) {
      expectError(await guest.send(method, path, method === 'POST' ? {} : undefined, bare), 'FORBIDDEN');
    }
    const health = await guest.send('GET', '/health', undefined, bare);
    expect(health).toMatchObject({ status: 200, body: { ok: true, version: 'test', prompts: 7 } });
  });

  it('refuses calls that did not come through the CDN', async () => {
    const w = createWorld(bundle, { config: { originVerify: 'cdn-secret' } });
    const guest = w.guest();
    expectError(await guest.send('GET', '/session'), 'FORBIDDEN');
    expectError(await guest.send('GET', '/session', undefined, { 'x-origin-verify': 'cdn-secreT' }), 'FORBIDDEN');
    expect((await guest.send('GET', '/session', undefined, { 'x-origin-verify': 'cdn-secret' })).status).toBe(200);
  });

  it('answers unknown routes and methods with 404 and sends no CORS headers', async () => {
    const guest = createWorld(bundle).guest();
    await guest.session();
    for (const [method, path] of [
      ['GET', '/nope'],
      ['GET', '/__test/reset'],
      ['POST', '/__test/clock'],
      ['DELETE', '/runs'],
      ['PUT', '/runs/d-2026-12-24'],
      ['GET', '/runs/d-2026-12-24/rounds/0/answer'],
      ['OPTIONS', '/session'],
    ] as const) {
      const reply = await guest.send(method, path, undefined, { origin: 'https://evil.example' });
      expectError(reply, 'NOT_FOUND');
      expect([...reply.headers.keys()].filter((h) => h.startsWith('access-control'))).toEqual([]);
    }
  });
});

describe('guest cookie', () => {
  it('is minted once with the right attributes', async () => {
    const w = createWorld(bundle);
    const guest = w.guest();
    const first = await guest.send('GET', '/session');
    const header = first.headers.get('set-cookie')!;
    expect(header).toMatch(/^qid=v1\.[\w-]{22}\.[0-9a-z]+\.[\w-]{22}; /);
    expect(header.split('; ').slice(1).sort()).toEqual([
      'HttpOnly',
      'Max-Age=34560000',
      'Path=/',
      'SameSite=Lax',
      'Secure',
    ]);
    expect((await guest.send('GET', '/session')).headers.get('set-cookie')).toBeNull();
    const local = createWorld(bundle, { config: { secureCookie: false } }).guest();
    expect((await local.send('GET', '/session')).headers.get('set-cookie')).not.toContain('Secure');
  });

  it('is renewed after 30 days for the same guest', async () => {
    const w = createWorld(bundle);
    const guest = w.guest();
    await guest.session();
    const [old, gid] = [guest.cookie, guest.cookie.split('.')[1]];
    w.clock.now += 30 * 86_400_000;
    await guest.session();
    expect(guest.cookie).toBe(old);
    w.clock.now += 1000;
    await guest.session();
    expect(guest.cookie).not.toBe(old);
    expect(guest.cookie.split('.')[1]).toBe(gid);
  });

  it('is required, and a changed one is refused', async () => {
    const w = createWorld(bundle);
    const { guest, runId } = await newPlayer(w);
    const [name, gid, iat, sig] = guest.cookie.split('.') as [string, string, string, string];
    const flip = (text: string) => (text.startsWith('A') ? 'B' : 'A') + text.slice(1);
    for (const cookie of [
      '',
      'qid=',
      'qid=v1.x.y.z',
      [name, flip(gid), iat, sig].join('.'),
      [name, gid, `${iat}0`, sig].join('.'),
      [name, gid, iat, flip(sig)].join('.'),
      [name, gid, iat].join('.'),
      `${guest.cookie}x`,
    ]) {
      const other = w.guest();
      other.cookie = cookie;
      expectError(await other.run(runId), 'NO_SESSION');
      expectError(await other.create('daily'), 'NO_SESSION');
      expectError(await other.start(runId, 0), 'NO_SESSION');
      expectError(await other.sheet(runId, 0), 'NO_SESSION');
      await other.session();
      expect(other.cookie.split('.')[1]).not.toBe(gid);
    }
  });

  it("hides one guest's runs from another", async () => {
    const w = createWorld(bundle);
    const { runId } = await newPlayer(w);
    const other = w.guest();
    await other.session();
    expectError(await other.run(runId), 'NOT_FOUND');
    expectError(await other.start(runId, 0), 'NOT_FOUND');
    expectError(await other.answer(runId, 0, 'red'), 'NOT_FOUND');
    expectError(await other.close(runId, 0), 'NOT_FOUND');
    expectError(await other.sheet(runId, 0), 'NOT_FOUND');
  });

  it('survives rotation of the secret', async () => {
    const [previous, next] = ['p'.repeat(40), 'n'.repeat(40)];
    const token = { guestId: 'A'.repeat(22), issuedAt: 1_800_000_000 };
    const old = await createCookieSigner(previous).sign(token);
    const rotated = createCookieSigner(`${next},${previous}`);
    expect(await rotated.verify(old)).toEqual(token);
    expect(await createCookieSigner(next).verify(await rotated.sign(token))).toEqual(token);
    expect(await createCookieSigner(next).verify(old)).toBeNull();
  });

  it('is not used by the in-page build, which has one local guest', async () => {
    const guest = createWorld(bundle, { config: { standalone: true, cookieSecret: '' } }).guest();
    const session = await guest.send('GET', '/session');
    expect(session.headers.get('set-cookie')).toBeNull();
    const { body } = await guest.create('daily');
    expect((await guest.session()).daily!.runId).toBe(body.runId);
  });
});

describe('input', () => {
  it('refuses malformed requests with 400', async () => {
    const w = createWorld(bundle);
    const { guest, runId } = await newPlayer(w);
    await openRound(w, guest, runId, 0);
    const path = `/runs/${runId}/rounds/0/answer`;
    const id = { attemptId: 'attempt-0001' };
    const bad: unknown[] = [
      { ...id, text: 'x'.repeat(61) },
      { ...id, text: '' },
      { ...id, text: ' \t\n ' },
      { ...id, text: 5 },
      { ...id, text: null },
      { ...id },
      { text: 'red' },
      { text: 'red', attemptId: 'short' },
      { text: 'red', attemptId: 'has spaces in it' },
      { ...id, text: 'red', extra: 1 },
      { ...id, text: 'red', final: 'yes' },
      { ...id, text: 'red', suggestionId: '' },
      [],
      null,
      'null',
      '{"text":',
      '',
      { ...id, text: 'x'.repeat(10_000) },
    ];
    for (const body of bad) expectError(await guest.send('POST', path, body), 'BAD_REQUEST');
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'application/jsonp', '']) {
      const reply = await guest.send('POST', path, { ...id, text: 'red' }, { 'content-type': type });
      expectError(reply, 'BAD_REQUEST');
    }
    for (const bodyless of [`/runs/${runId}/rounds/0/start`, `/runs/${runId}/rounds/0/close`, '/runs']) {
      expectError(await guest.send('POST', bodyless), 'BAD_REQUEST');
      expectError(await guest.send('POST', bodyless, { unexpected: true }), 'BAD_REQUEST');
    }
    const run = (await guest.run(runId)).body;
    expect(run.current!.attemptsLeft).toBe(40);
    const typed = await guest.send(
      'POST',
      path,
      { ...id, text: 'red' },
      { 'content-type': 'Application/JSON; charset=UTF-8' },
    );
    expect(typed.status).toBe(200);
  });

  it('refuses malformed ids and rounds with 400', async () => {
    const guest = createWorld(bundle).guest();
    await guest.session();
    for (const id of ['x', 'd-2026', 'p-short', 'META', 'd-2026-12-24%00', "p-'%20or%201=1--%20------"]) {
      expectError(await guest.run(id), 'BAD_REQUEST');
    }
    for (const n of ['7', '-1', '1.5', 'x', '1e9', '%20', '0x0', '0e5', '+0', '%2B0', '-0', '00', '0.0', '%D9%A0']) {
      expectError(await guest.send('GET', `/runs/d-2026-12-24/rounds/${n}/sheet`), 'BAD_REQUEST');
    }
    expectError(await guest.run('d-2026-12-24'), 'NOT_FOUND');
  });

  it('counts the bytes that arrive, whatever content-length says', async () => {
    const w = createWorld(bundle);
    const guest = w.guest();
    await guest.session();
    const stream = new ReadableStream({
      pull(controller) {
        controller.enqueue(new Uint8Array(600).fill(32));
      },
    });
    const res = await w.app.request('/api/runs', {
      method: 'POST',
      headers: {
        'x-quantillion': '1',
        'content-type': 'application/json',
        'content-length': '2',
        cookie: guest.cookie,
      },
      body: stream,
      duplex: 'half',
    } as RequestInit);
    expect(res.status).toBe(400);
  });

  it('takes odd but legal text as a wrong answer', async () => {
    const w = createWorld(bundle);
    const { guest, runId } = await newPlayer(w);
    await openRound(w, guest, runId, 0);
    const odd = [
      '\u0000\u0007\u001b[2J',
      '😀'.repeat(30),
      '🏳️‍🌈',
      'مرحبا بالعالم',
      '\u202eder',
      '\ud800',
      '<script>alert(1)</script>',
      "'; DROP TABLE runs;--",
      '__proto__',
      'constructor',
      '{{7*7}}',
      '%s%n%x',
      '-'.repeat(60),
    ];
    for (const text of odd) {
      const { status, body } = await guest.answer(runId, 0, text);
      expect([status, body.status], text).toEqual([200, 'unknown']);
    }
    // Sixty characters after trimming are fine, whatever surrounds them.
    expect((await guest.answer(runId, 0, `   ${'x'.repeat(60)}   `)).status).toBe(200);
  });
});

describe('round conflicts', () => {
  it('sends the run with ROUND_NOT_OPEN', async () => {
    const w = createWorld(bundle);
    const { guest, runId } = await newPlayer(w);
    for (const reply of [await guest.close(runId, 0), await guest.answer(runId, 0, 'red')]) {
      expect(reply).toMatchObject({
        status: 409,
        body: { error: { code: 'ROUND_NOT_OPEN' }, run: { runId, phase: 'idle' }, serverNow: NOON },
      });
    }
    await openRound(w, guest, runId, 0);
    const closed = (await timeOut(w, guest, runId, 0)).body;
    expect((await guest.close(runId, 0)).body).toEqual(closed);
  });
});

describe('failures', () => {
  it('hides the details of an unexpected error and logs them', async () => {
    const store = new MemoryStore();
    const w = createWorld(bundle, { store });
    const { guest, runId } = await newPlayer(w);
    store.getRun = async () => {
      throw new Error('secret table name');
    };
    const reply = await guest.run(runId);
    expectError(reply, 'INTERNAL');
    expect(JSON.stringify(reply.body)).not.toContain('secret');
    expect(w.log).toEqual([expect.objectContaining({ evt: 'error', method: 'GET', path: `/api/runs/${runId}` })]);
    expect(JSON.stringify(w.log)).not.toContain(guest.cookie.split('.')[1]);
    expect(JSON.stringify(w.log)).not.toContain(SECRET);
  });

  it('answers 503 when a prompt has gone missing', async () => {
    const w = createWorld(bundle, { content: { prompt: () => undefined, index: () => undefined } });
    const { guest, runId } = await newPlayer(w);
    expectError(await guest.start(runId, 0), 'UNAVAILABLE');
  });

  it('answers 409 CONFLICT when the write keeps losing', async () => {
    const store = new MemoryStore();
    const w = createWorld(bundle, { store });
    const { guest, runId } = await newPlayer(w);
    let writes = 0;
    store.commitRun = async () => {
      writes++;
      return false;
    };
    expectError(await guest.start(runId, 0), 'CONFLICT');
    expect(writes).toBe(4);
  });

  it('plays on without figures when they cannot be read, and tries again', async () => {
    const store = new MemoryStore();
    const w = createWorld(bundle, { store });
    let reads = 0;
    store.getTallies = async () => {
      reads++;
      throw new Error('down');
    };
    const { guest, runId } = await newPlayer(w);
    await openRound(w, guest, runId, 0);
    expect((await guest.answer(runId, 0, 'red')).body.status).toBe('accepted');
    expect((await guest.run(runId)).status).toBe(200);
    expect(reads).toBe(2);
    expect(w.log).toContainEqual({ evt: 'figures_failed', key: 'fx-colour', error: 'Error' });
  });

  it('reads figures at most once in 15 seconds', async () => {
    const store = new MemoryStore();
    const w = createWorld(bundle, { store });
    let reads = 0;
    const read = store.getTallies.bind(store);
    store.getTallies = (id) => {
      reads++;
      return read(id);
    };
    const { guest, runId } = await newPlayer(w);
    await openRound(w, guest, runId, 0);
    await guest.answer(runId, 0, 'red');
    await Promise.all([guest.run(runId), guest.run(runId), guest.session()]);
    w.clock.now += 14_999;
    await guest.run(runId);
    expect(reads).toBe(1);
    w.clock.now += 1;
    await guest.run(runId);
    expect(reads).toBe(2);
  });
});
