/** DynamoDB Store: one table, keys as in PLAN-types.md §6. Server only. */
import type { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, paginateQuery, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import {
  COOKIE_MAX_AGE_S,
  DAILY_RUN_TTL_S,
  type Effect,
  PRACTICE_RUN_TTL_S,
  type PromptTallies,
  type RunRecord,
  type ScoreHistogram,
} from '@quantillion/shared';
import type { GuestMeta, Store } from './types';

export interface DynamoStoreOptions {
  client: DynamoDBClient;
  table: string;
  log?: (event: Record<string, unknown>) => void;
  /** Server clock in epoch ms; used for the guest meta TTL. */
  now?: () => number;
}

const runItemKey = (guestId: string, runId: string) => ({ pk: `G#${guestId}`, sk: `RUN#${runId}` });
const metaKey = (guestId: string) => ({ pk: `G#${guestId}`, sk: 'META' });
const TOTAL = '#TOTAL';

/** Same retention as daily runs, counted from the day itself. */
const histogramTtl = (dayId: string) => Math.floor(Date.parse(`${dayId}T00:00:00Z`) / 1000) + DAILY_RUN_TTL_S;

function runItem(run: RunRecord) {
  const keep = run.mode === 'daily' ? DAILY_RUN_TTL_S : PRACTICE_RUN_TTL_S;
  return {
    ...runItemKey(run.guestId, run.runId),
    // Drops undefined optional fields, which the marshaller rejects. Done here because marshall options live on the
    // shared client config, where any other DynamoDBDocumentClient.from(client) call would overwrite them.
    doc: JSON.parse(JSON.stringify(run)) as RunRecord,
    version: run.version,
    ttl: Math.floor(run.createdAt / 1000) + keep,
  };
}

function isConditionFailure(error: unknown): boolean {
  return error instanceof Error && error.name === 'ConditionalCheckFailedException';
}

export class DynamoStore implements Store {
  private readonly db: DynamoDBDocumentClient;
  private readonly table: string;
  private readonly log: (event: Record<string, unknown>) => void;
  private readonly now: () => number;

  constructor(options: DynamoStoreOptions) {
    this.db = DynamoDBDocumentClient.from(options.client);
    this.table = options.table;
    this.log = options.log ?? (() => {});
    this.now = options.now ?? Date.now;
  }

  async getRun(guestId: string, runId: string): Promise<RunRecord | null> {
    const { Item } = await this.db.send(
      new GetCommand({ TableName: this.table, Key: runItemKey(guestId, runId), ConsistentRead: true }),
    );
    return Item ? { ...(Item.doc as RunRecord), version: Item.version as number } : null;
  }

  async createRun(run: RunRecord): Promise<boolean> {
    try {
      await this.db.send(
        new PutCommand({
          TableName: this.table,
          Item: runItem(run),
          ConditionExpression: 'attribute_not_exists(pk)',
        }),
      );
      return true;
    } catch (error) {
      if (isConditionFailure(error)) return false;
      throw error;
    }
  }

  async commitRun(run: RunRecord, expectedVersion: number): Promise<boolean> {
    try {
      await this.db.send(
        new PutCommand({
          TableName: this.table,
          Item: runItem({ ...run, version: expectedVersion + 1 }),
          ConditionExpression: '#v = :expected',
          ExpressionAttributeNames: { '#v': 'version' },
          ExpressionAttributeValues: { ':expected': expectedVersion },
        }),
      );
      return true;
    } catch (error) {
      if (isConditionFailure(error)) return false;
      throw error;
    }
  }

  async getGuestMeta(guestId: string): Promise<GuestMeta> {
    const { Item } = await this.db.send(
      new GetCommand({ TableName: this.table, Key: metaKey(guestId), ConsistentRead: true }),
    );
    return {
      practiceRunId: (Item?.practiceRunId as string | null | undefined) ?? null,
      lastPracticePromptIds: (Item?.lastPracticePromptIds as string[] | undefined) ?? [],
    };
  }

  async putGuestMeta(guestId: string, meta: GuestMeta): Promise<void> {
    await this.db.send(
      new PutCommand({
        TableName: this.table,
        Item: {
          ...metaKey(guestId),
          practiceRunId: meta.practiceRunId,
          lastPracticePromptIds: meta.lastPracticePromptIds,
          ttl: Math.floor(this.now() / 1000) + COOKIE_MAX_AGE_S,
        },
      }),
    );
  }

  async applyEffects(effects: Effect[]): Promise<void> {
    await Promise.all(effects.map((e) => this.applyEffect(e)));
  }

  private async applyEffect(e: Effect): Promise<void> {
    try {
      if (e.type === 'reject') {
        this.log({ evt: 'reject', promptId: e.promptId, norm: e.norm });
      } else if (e.type === 'tally') {
        const pk = `TALLY#${e.promptId}`;
        await Promise.all([
          e.answerId === null ? undefined : this.increment(pk, `A#${e.answerId}`),
          this.increment(pk, TOTAL),
        ]);
      } else {
        const pk = `HIST#${e.dayId}`;
        const ttl = histogramTtl(e.dayId);
        await Promise.all([
          this.increment(pk, `B#${String(e.total).padStart(4, '0')}`, ttl),
          this.increment(pk, TOTAL, ttl),
        ]);
      }
    } catch (error) {
      try {
        this.log({ evt: 'effect_failed', type: e.type, error: error instanceof Error ? error.name : 'unknown' });
      } catch {
        // Counters are display-only: nothing here may fail the request.
      }
    }
  }

  private async increment(pk: string, sk: string, ttl?: number): Promise<void> {
    await this.db.send(
      new UpdateCommand({
        TableName: this.table,
        Key: { pk, sk },
        UpdateExpression: ttl === undefined ? 'ADD #n :one' : 'SET #ttl = :ttl ADD #n :one',
        ExpressionAttributeNames: ttl === undefined ? { '#n': 'n' } : { '#n': 'n', '#ttl': 'ttl' },
        ExpressionAttributeValues: ttl === undefined ? { ':one': 1 } : { ':one': 1, ':ttl': ttl },
      }),
    );
  }

  async getTallies(promptId: string): Promise<PromptTallies> {
    const { total, entries } = await this.readCounters(`TALLY#${promptId}`);
    return { total, counts: Object.fromEntries(entries.map(([sk, n]) => [sk.slice(2), n])) };
  }

  async getHistogram(dayId: string): Promise<ScoreHistogram> {
    const { total, entries } = await this.readCounters(`HIST#${dayId}`);
    return { total, buckets: Object.fromEntries(entries.map(([sk, n]) => [String(Number(sk.slice(2))), n])) };
  }

  private async readCounters(pk: string): Promise<{ total: number; entries: [string, number][] }> {
    let total = 0;
    const entries: [string, number][] = [];
    const pages = paginateQuery(
      { client: this.db },
      { TableName: this.table, KeyConditionExpression: 'pk = :pk', ExpressionAttributeValues: { ':pk': pk } },
    );
    for await (const page of pages) {
      for (const item of page.Items ?? []) {
        if (item.sk === TOTAL) total = item.n as number;
        else entries.push([item.sk as string, item.n as number]);
      }
    }
    return { total, entries };
  }
}
