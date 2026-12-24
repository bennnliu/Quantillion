import { loadFixtureBundle } from '@quantillion/content/load';
import { afterAll } from 'vitest';
import { DynamoStore } from '../src/store/dynamo';
import { buildRealBundle } from './bundles';
import { describeCore, describeFull } from './contract';
import { startDynalite } from './dynalite';

const fixtures = loadFixtureBundle();
const real = buildRealBundle();
const TABLE = 'quantillion-contract';
const dynamo = await startDynalite(TABLE);
afterAll(() => dynamo.stop());

describeCore('fixtures, memory', fixtures);
describeCore('real content, memory', real);
describeCore('fixtures, DynamoDB', fixtures, () => new DynamoStore({ client: dynamo.client, table: TABLE }));
describeFull('fixtures', fixtures);
describeFull('real content', real);
