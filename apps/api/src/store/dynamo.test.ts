import type { AddressInfo } from 'node:net';
import { CreateTableCommand, DescribeTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand } from '@aws-sdk/lib-dynamodb';
import { DAILY_RUN_TTL_S, PRACTICE_RUN_TTL_S } from '@quantillion/shared';
// @ts-expect-error dynalite ships no types
import dynalite from 'dynalite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeStoreConformance, sampleRun } from './conformance';
import { DynamoStore } from './dynamo';

const TABLE = 'quantillion-test';
const server = dynalite({ createTableMs: 0 });
let client: DynamoDBClient;
let store: DynamoStore;

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  client = new DynamoDBClient({
    endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    region: 'us-east-1',
    credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
  });
  await client.send(
    new CreateTableCommand({
      TableName: TABLE,
      BillingMode: 'PAY_PER_REQUEST',
      AttributeDefinitions: [
        { AttributeName: 'pk', AttributeType: 'S' },
        { AttributeName: 'sk', AttributeType: 'S' },
      ],
      KeySchema: [
        { AttributeName: 'pk', KeyType: 'HASH' },
        { AttributeName: 'sk', KeyType: 'RANGE' },
      ],
    }),
  );
  for (let i = 0; i < 100; i++) {
    const { Table } = await client.send(new DescribeTableCommand({ TableName: TABLE }));
    if (Table?.TableStatus === 'ACTIVE') break;
    await new Promise((r) => setTimeout(r, 20));
  }
  store = new DynamoStore({ client, table: TABLE, now: () => 1_000_000 });
});

afterAll(async () => {
  client?.destroy();
  await new Promise((resolve) => server.close(resolve));
});

describeStoreConformance('dynamo (dynalite)', () => store);

describe('DynamoStore items', () => {
  const item = async (pk: string, sk: string) =>
    (await DynamoDBDocumentClient.from(client).send(new GetCommand({ TableName: TABLE, Key: { pk, sk } }))).Item;

  it('uses the planned keys and TTLs for runs, and keeps the TTL on commit', async () => {
    for (const [mode, runId, keep] of [
      ['daily', 'd-2026-12-24', DAILY_RUN_TTL_S],
      ['practice', 'p-abc', PRACTICE_RUN_TTL_S],
    ] as const) {
      const run = sampleRun({ mode, runId, createdAt: 5_000_999 });
      await store.createRun(run);
      await store.commitRun(run, 1);
      expect(await item(`G#${run.guestId}`, `RUN#${runId}`)).toMatchObject({ version: 2, ttl: 5000 + keep });
    }
  });

  it('uses the planned keys and TTLs for meta and counters', async () => {
    await store.putGuestMeta('g-ttl', { practiceRunId: null, lastPracticePromptIds: [] });
    expect((await item('G#g-ttl', 'META'))?.ttl).toBe(1000 + 400 * 86_400);
    await store.applyEffects([
      { type: 'tally', promptId: 'keys', answerId: 'a' },
      { type: 'finish', dayId: '2027-05-05', total: 300 },
    ]);
    const dayTtl = Date.UTC(2027, 4, 5) / 1000 + DAILY_RUN_TTL_S;
    expect(await item('TALLY#keys', 'A#a')).toEqual({ pk: 'TALLY#keys', sk: 'A#a', n: 1 });
    expect(await item('TALLY#keys', '#TOTAL')).toMatchObject({ n: 1 });
    expect(await item('HIST#2027-05-05', 'B#0300')).toMatchObject({ n: 1, ttl: dayTtl });
    expect(await item('HIST#2027-05-05', '#TOTAL')).toMatchObject({ n: 1, ttl: dayTtl });
  });

  it('accepts undefined optional fields in a record', async () => {
    const run = sampleRun();
    run.rounds[0]!.prompt = { extra: undefined } as never;
    await expect(store.createRun(run)).resolves.toBe(true);
  });

  it('paginates a partition larger than one query page', async () => {
    const promptId = 'big';
    // Long sort keys push the partition over the 1 MB page limit.
    const ids = Array.from({ length: 1100 }, (_, i) => `${i}-${'x'.repeat(1000)}`);
    for (let i = 0; i < ids.length; i += 100) {
      await store.applyEffects(ids.slice(i, i + 100).map((answerId) => ({ type: 'tally', promptId, answerId })));
    }
    const tallies = await store.getTallies(promptId);
    expect(tallies.total).toBe(1100);
    expect(Object.keys(tallies.counts)).toHaveLength(1100);
  }, 60_000);

  it('logs and swallows counter failures, but not run write failures', async () => {
    const events: Record<string, unknown>[] = [];
    const broken = new DynamoStore({ client, table: 'no-such-table', log: (e) => events.push(e) });
    await expect(broken.applyEffects([{ type: 'tally', promptId: 'q', answerId: 'a' }])).resolves.toBeUndefined();
    expect(events).toEqual([{ evt: 'effect_failed', type: 'tally', error: 'ResourceNotFoundException' }]);
    await expect(broken.createRun(sampleRun())).rejects.toThrow();
    await expect(broken.commitRun(sampleRun(), 1)).rejects.toThrow();
  });
});
