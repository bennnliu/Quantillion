/** Configuration from environment variables. Pure: the entries pass process.env in. */
import {
  COUNTDOWN_MS,
  GRACE_MS,
  MAX_ATTEMPTS_PER_ROUND,
  MAX_SUGGESTIONS_PER_ROUND,
  ROUND_MS,
  type RunConfig,
} from '@quantillion/shared';

export type Env = Record<string, string | undefined>;

export const DEFAULT_RUN_CONFIG: RunConfig = {
  roundMs: ROUND_MS,
  countdownMs: COUNTDOWN_MS,
  graceMs: GRACE_MS,
  maxAttempts: MAX_ATTEMPTS_PER_ROUND,
  maxSuggestions: MAX_SUGGESTIONS_PER_ROUND,
};

const MIN_SECRET_LENGTH = 32;
const DEV_COOKIE_SECRET = 'quantillion-local-development-only-secret';

export interface Secrets {
  /** "current" or "current,previous". */
  cookieSecret: string;
  originVerify: string | null;
}

export interface ServerSettings {
  production: boolean;
  /** DynamoDB table. null: keep everything in memory. */
  table: string | null;
  secureCookie: boolean;
  version: string;
}

/** Test-only overrides, read by the Node entry alone. */
export interface TestSettings {
  run: RunConfig;
  fixtures: boolean;
  hooks: boolean;
}

const isProduction = (env: Env) => env.NODE_ENV === 'production';

function flag(env: Env, name: string, fallback: boolean): boolean {
  const value = env[name]?.trim().toLowerCase();
  if (!value) return fallback;
  if (value === '1' || value === 'true') return true;
  if (value === '0' || value === 'false') return false;
  throw new Error(`${name} must be true or false.`);
}

function integer(env: Env, name: string, fallback: number, max: number): number {
  const value = env[name]?.trim();
  if (!value) return fallback;
  if (!/^\d+$/.test(value) || Number(value) > max) throw new Error(`${name} must be a whole number from 0 to ${max}.`);
  return Number(value);
}

export function readSettings(env: Env): ServerSettings {
  return {
    production: isProduction(env),
    table: env.Q_TABLE || null,
    secureCookie: flag(env, 'Q_SECURE_COOKIE', isProduction(env)),
    version: env.Q_VERSION || 'dev',
  };
}

export const readPort = (env: Env): number => integer(env, 'PORT', 8080, 65_535);

const TEST_VARIABLES = ['Q_ROUND_MS', 'Q_COUNTDOWN_MS', 'Q_GRACE_MS', 'Q_FIXTURES', 'Q_TEST_HOOKS'];

export function readTestSettings(env: Env): TestSettings {
  const used = TEST_VARIABLES.filter((name) => env[name]);
  if (isProduction(env) && used.length > 0) {
    throw new Error(`${used.join(', ')} cannot be used when NODE_ENV is production.`);
  }
  const hooks = flag(env, 'Q_TEST_HOOKS', false);
  if (hooks && env.Q_TABLE) throw new Error('Q_TEST_HOOKS works with the memory store only: unset Q_TABLE.');
  const ms = (name: string, fallback: number) => integer(env, name, fallback, 3_600_000);
  return {
    run: {
      ...DEFAULT_RUN_CONFIG,
      roundMs: ms('Q_ROUND_MS', ROUND_MS),
      countdownMs: ms('Q_COUNTDOWN_MS', COUNTDOWN_MS),
      graceMs: ms('Q_GRACE_MS', GRACE_MS),
    },
    fixtures: flag(env, 'Q_FIXTURES', false),
    hooks,
  };
}

/**
 * The secrets, from Q_SECRET_ARN (JSON read through `fetchSecret`) or Q_COOKIE_SECRET. Outside production a fixed
 * secret stands in, with a warning. Error messages never quote a secret.
 */
export async function readSecrets(
  env: Env,
  fetchSecret: (arn: string) => Promise<string>,
  warn: (message: string) => void,
): Promise<Secrets> {
  if (env.Q_SECRET_ARN) return parseSecretJson(await fetchSecret(env.Q_SECRET_ARN));
  if (env.Q_COOKIE_SECRET) return { cookieSecret: checkCookieSecret(env.Q_COOKIE_SECRET), originVerify: null };
  if (isProduction(env)) throw new Error('Set Q_COOKIE_SECRET or Q_SECRET_ARN: production needs a cookie secret.');
  warn('Using the built-in development cookie secret. Set Q_COOKIE_SECRET before other people can reach this server.');
  return { cookieSecret: DEV_COOKIE_SECRET, originVerify: null };
}

function parseSecretJson(json: string): Secrets {
  let value: { cookieSecret?: unknown; originVerify?: unknown } | null;
  try {
    value = JSON.parse(json);
  } catch {
    throw new Error('The secret in Q_SECRET_ARN is not valid JSON.');
  }
  if (typeof value?.cookieSecret !== 'string') throw new Error('The secret in Q_SECRET_ARN has no cookieSecret.');
  const { cookieSecret, originVerify } = value;
  return {
    cookieSecret: checkCookieSecret(cookieSecret),
    originVerify: typeof originVerify === 'string' && originVerify !== '' ? originVerify : null,
  };
}

function checkCookieSecret(value: string): string {
  if (value.split(',').some((key) => key.trim().length < MIN_SECRET_LENGTH)) {
    throw new Error(`Every cookie secret needs at least ${MIN_SECRET_LENGTH} characters.`);
  }
  return value;
}
