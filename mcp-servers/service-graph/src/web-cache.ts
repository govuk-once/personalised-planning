/**
 * web-cache.ts — Web tool responses cached per run, in DynamoDB
 *
 * Every Lambda invocation is a fresh process, so the cache is a table:
 * partition key `run_id`, sort key `request` (the tool plus the normalised
 * query or URL), holding { status, body, retrieved_at } and an `expires_at`
 * TTL. Every plan in a run that makes the same request sees the same content.
 *
 *   WEB_CACHE_TABLE   the table name (sg-exp-web-cache)
 *   WEB_CACHE_RUN_ID  the run, set by the deploy script and recorded by the harness
 *
 * Set both or neither: with neither, the web tools don't cache (local runs).
 * Two plans fetching the same new URL at once may both download it; the first
 * write wins and both get what was stored.
 */

import {
  ConditionalCheckFailedException,
  DynamoDBClient,
  GetItemCommand,
  PutItemCommand,
} from '@aws-sdk/client-dynamodb';
import type { WebCache, WebResponse } from './web-tools.js';

const TTL_DAYS = 90;

/** The part of DynamoDBClient the cache uses, so tests can stub it. */
export interface DynamoSend {
  send(command: GetItemCommand | PutItemCommand): Promise<unknown>;
}

type Item = Record<string, { S?: string; N?: string }>;

export class DynamoWebCache implements WebCache {
  constructor(
    private readonly client: DynamoSend,
    private readonly table: string,
    private readonly runId: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private key(request: string) {
    return { run_id: { S: this.runId }, request: { S: request } };
  }

  async get(request: string): Promise<WebResponse | undefined> {
    const result = (await this.client.send(new GetItemCommand({
      TableName: this.table,
      Key: this.key(request),
      ConsistentRead: true,
    }))) as { Item?: Item };

    const item = result.Item;
    if (!item) return undefined;
    return {
      status:       Number(item.status?.N),
      body:         item.body?.S ?? '',
      retrieved_at: item.retrieved_at?.S ?? '',
    };
  }

  async putIfAbsent(request: string, response: WebResponse): Promise<WebResponse> {
    const expiresAt = Math.floor(this.now().getTime() / 1000) + TTL_DAYS * 24 * 60 * 60;
    try {
      await this.client.send(new PutItemCommand({
        TableName: this.table,
        Item: {
          ...this.key(request),
          status:       { N: String(response.status) },
          body:         { S: response.body },
          retrieved_at: { S: response.retrieved_at },
          expires_at:   { N: String(expiresAt) },
        },
        ConditionExpression: 'attribute_not_exists(run_id)',
      }));
      return response;
    } catch (err) {
      if (!(err instanceof ConditionalCheckFailedException)) throw err;
      return (await this.get(request)) ?? response;
    }
  }
}

/** The cache the environment asks for, or undefined. Throws if only one of the two settings is set. */
export function webCacheFromEnv(env: NodeJS.ProcessEnv = process.env, client?: DynamoSend): WebCache | undefined {
  const table = env.WEB_CACHE_TABLE?.trim();
  const runId = env.WEB_CACHE_RUN_ID?.trim();
  if (!table && !runId) return undefined;
  if (!table || !runId) {
    throw new Error('Set both WEB_CACHE_TABLE and WEB_CACHE_RUN_ID, or neither.');
  }
  return new DynamoWebCache(client ?? new DynamoDBClient({}), table, runId);
}
