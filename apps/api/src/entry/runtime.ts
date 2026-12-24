/** What the Node and Lambda entries share: secrets, store and the dependencies of createApp. */
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { type ContentRepo, createContentRepo } from '@quantillion/content';
import type { ContentBundle, RunConfig } from '@quantillion/shared';
import type { AppDeps } from '../app';
import { randomId } from '../auth/ids';
import { type Env, readSecrets, readSettings } from '../config';
import { DynamoStore } from '../store/dynamo';
import { MemoryStore } from '../store/memory';

type Log = AppDeps['log'];

export const log: Log = (event) => console.log(JSON.stringify(event));

export interface RuntimeOptions {
  env: Env;
  bundle: ContentBundle;
  run: RunConfig;
  now?: () => number;
}

export async function createDeps({ env, bundle, run, now = Date.now }: RuntimeOptions): Promise<AppDeps> {
  const settings = readSettings(env);
  const secrets = await readSecrets(env, fetchSecret, (message) => log({ evt: 'warning', message }));
  const content: ContentRepo = createContentRepo(bundle);
  const store = settings.table
    ? new DynamoStore({ client: new DynamoDBClient({}), table: settings.table, log, now })
    : new MemoryStore({ log });
  return {
    store,
    content,
    now,
    random: Math.random,
    newId: randomId,
    config: {
      ...run,
      ...secrets,
      secureCookie: settings.secureCookie,
      standalone: false,
      version: settings.version,
    },
    log,
  };
}

async function fetchSecret(SecretId: string): Promise<string> {
  const { SecretString } = await new SecretsManagerClient({}).send(new GetSecretValueCommand({ SecretId }));
  if (!SecretString) throw new Error('The secret in Q_SECRET_ARN is empty.');
  return SecretString;
}
