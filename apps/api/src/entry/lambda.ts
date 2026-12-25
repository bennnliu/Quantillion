/** AWS Lambda entry. scripts/build-api.mjs bundles it to index.mjs with bundle.json beside it. */
import { readFileSync } from 'node:fs';
import { handle } from '@hono/aws-lambda';
import { type ContentBundle, dayIdFor, sheetNoFor } from '@quantillion/shared';
import { createApp } from '../app';
import { DEFAULT_RUN_CONFIG } from '../config';
import { createDeps } from './runtime';

// Runs once per cold start. A failure here stops the function from starting, which the error alarm reports.
const bundle = JSON.parse(readFileSync(new URL('./bundle.json', import.meta.url), 'utf8')) as ContentBundle;
const deps = await createDeps({ env: process.env, bundle, run: DEFAULT_RUN_CONFIG });
if (!process.env.Q_TABLE) throw new Error('Set Q_TABLE: Lambda instances do not share memory.');
if (deps.config.originVerify === null) throw new Error('The secret has no originVerify: the CDN check would be off.');

// An index takes a moment to build. While it starts, an instance has a full processor and no player is waiting; later
// it has a third of one, in the middle of a round.
for (const id of deps.content.dailyPromptIds(sheetNoFor(dayIdFor(deps.now())))) deps.content.index(id);

export const handler = handle(createApp(deps));
