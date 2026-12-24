import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_RUN_CONFIG, readPort, readSecrets, readSettings, readTestSettings } from '../src/config';

const LONG = 'a'.repeat(32);
const production = { NODE_ENV: 'production' };
const noFetch = () => Promise.reject(new Error('not expected'));

describe('settings', () => {
  it('has safe defaults', () => {
    expect(readSettings({})).toEqual({ production: false, table: null, secureCookie: false, version: 'dev' });
    expect(readSettings({ ...production, Q_TABLE: 't', Q_VERSION: 'abc' })).toEqual({
      production: true,
      table: 't',
      secureCookie: true,
      version: 'abc',
    });
    expect(readSettings({ ...production, Q_SECURE_COOKIE: 'false' }).secureCookie).toBe(false);
    expect(() => readSettings({ Q_SECURE_COOKIE: 'maybe' })).toThrow('Q_SECURE_COOKIE');
  });

  it('checks the port', () => {
    expect([readPort({}), readPort({ PORT: '8803' })]).toEqual([8080, 8803]);
    for (const PORT of ['x', '-1', '70000']) expect(() => readPort({ PORT })).toThrow('PORT');
  });

  it('reads test overrides, but never in production', () => {
    expect(readTestSettings({ ...production, Q_ROUND_MS: '', Q_TEST_HOOKS: '' })).toEqual({
      run: DEFAULT_RUN_CONFIG,
      fixtures: false,
      hooks: false,
    });
    expect(readTestSettings({ Q_ROUND_MS: '900', Q_COUNTDOWN_MS: '0', Q_FIXTURES: '1', Q_TEST_HOOKS: '1' })).toEqual({
      run: { ...DEFAULT_RUN_CONFIG, roundMs: 900, countdownMs: 0 },
      fixtures: true,
      hooks: true,
    });
    for (const name of ['Q_ROUND_MS', 'Q_COUNTDOWN_MS', 'Q_GRACE_MS', 'Q_FIXTURES', 'Q_TEST_HOOKS']) {
      expect(() => readTestSettings({ ...production, [name]: '1' })).toThrow(name);
    }
    expect(() => readTestSettings({ Q_TEST_HOOKS: '1', Q_TABLE: 't' })).toThrow('Q_TABLE');
  });
});

describe('secrets', () => {
  it('come from Q_COOKIE_SECRET, current and previous', async () => {
    const value = `${LONG},${LONG}b`;
    expect(await readSecrets({ ...production, Q_COOKIE_SECRET: value }, noFetch, vi.fn())).toEqual({
      cookieSecret: value,
      originVerify: null,
    });
    for (const bad of ['short', `${LONG},`, `${LONG},short`]) {
      await expect(readSecrets({ Q_COOKIE_SECRET: bad }, noFetch, vi.fn())).rejects.toThrow('32 characters');
    }
  });

  it('come from Q_SECRET_ARN as JSON', async () => {
    const env = { ...production, Q_SECRET_ARN: 'arn' };
    const read = (json: string) => readSecrets(env, async () => json, vi.fn());
    const both = { cookieSecret: LONG, originVerify: 'cdn' };
    expect(await read(JSON.stringify(both))).toEqual(both);
    expect((await read(JSON.stringify({ cookieSecret: LONG }))).originVerify).toBeNull();
    for (const bad of ['hunter2-not-json', 'null', '{}', '{"cookieSecret":"hunter2"}']) {
      const error = await read(bad).catch((e: Error) => e);
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).not.toContain('hunter2');
    }
  });

  it('are required in production and replaced, with a warning, elsewhere', async () => {
    await expect(readSecrets(production, noFetch, vi.fn())).rejects.toThrow('Q_COOKIE_SECRET');
    const warn = vi.fn();
    expect((await readSecrets({}, noFetch, warn)).cookieSecret.length).toBeGreaterThanOrEqual(32);
    expect(warn).toHaveBeenCalledOnce();
  });
});
