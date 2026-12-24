// Web responses cached per run (spec: web-baseline-tools, "Web responses cached per run").
// The DynamoDB client is stubbed with an in-memory table.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ConditionalCheckFailedException, GetItemCommand, PutItemCommand } from '@aws-sdk/client-dynamodb';
import { DynamoWebCache, webCacheFromEnv, type DynamoSend } from './web-cache.js';
import { fetchGovukPage, parseAllowedHosts, searchGovuk, type WebDeps } from './web-tools.js';

const SETTINGS = { allowedHosts: parseAllowedHosts(undefined), blockStepByStep: false };

/** An in-memory table that honours the conditional put. */
function stubTable() {
  const items = new Map<string, Record<string, unknown>>();
  const keyOf = (key: any) => `${key.run_id.S}|${key.request.S}`;
  const client: DynamoSend = {
    async send(command) {
      if (command instanceof GetItemCommand) return { Item: items.get(keyOf(command.input.Key)) };
      if (command instanceof PutItemCommand) {
        const key = keyOf(command.input.Item);
        if (items.has(key)) {
          throw new ConditionalCheckFailedException({ message: 'exists', $metadata: {} });
        }
        items.set(key, command.input.Item as Record<string, unknown>);
        return {};
      }
      throw new Error('unexpected command');
    },
  };
  return { client, items };
}

function counter(body: string) {
  let downloads = 0;
  const deps: WebDeps = {
    fetch: (async () => { downloads++; return new Response(`<p>${body} ${downloads}</p>`); }) as typeof fetch,
    sleep: async () => {},
    now: () => new Date('2026-12-10T12:00:00Z'),
  };
  return { deps, downloads: () => downloads };
}

test('two identical fetches in one run download once and see the same content', async () => {
  const { client, items } = stubTable();
  const { deps, downloads } = counter('page');
  deps.cache = new DynamoWebCache(client, 'sg-exp-web-cache', 'run-1');

  const first = await fetchGovukPage('https://www.gov.uk/a', SETTINGS, deps);
  const second = await fetchGovukPage('https://www.gov.uk/a#section', SETTINGS, deps);
  assert.equal(downloads(), 1);
  assert.equal(second.text, first.text);

  const [item] = items.values() as unknown as Record<string, any>[];
  assert.equal(item.request.S, 'fetch_govuk_page https://www.gov.uk/a');
  assert.equal(item.retrieved_at.S, '2026-12-10T12:00:00.000Z');
  assert.ok(Number(item.expires_at.N) > Date.parse('2026-12-10') / 1000);
});

test('a new run ID downloads again', async () => {
  const { client } = stubTable();
  const { deps, downloads } = counter('page');

  deps.cache = new DynamoWebCache(client, 't', 'run-1');
  const first = await fetchGovukPage('https://www.gov.uk/a', SETTINGS, deps);
  deps.cache = new DynamoWebCache(client, 't', 'run-2');
  const second = await fetchGovukPage('https://www.gov.uk/a', SETTINGS, deps);

  assert.equal(downloads(), 2);
  assert.notEqual(second.text, first.text);
});

test('search is cached by normalised query', async () => {
  const { client } = stubTable();
  let downloads = 0;
  const deps: WebDeps = {
    fetch: (async () => {
      downloads++;
      return new Response(JSON.stringify({ results: [{ title: `T${downloads}`, description: 'd', link: '/x' }] }));
    }) as typeof fetch,
    sleep: async () => {},
    now: () => new Date(),
    cache: new DynamoWebCache(client, 't', 'run-1'),
  };
  const a = await searchGovuk('Learn  to drive', SETTINGS, deps);
  const b = await searchGovuk('learn to drive', SETTINGS, deps);
  assert.equal(downloads, 1);
  assert.equal(b.text, a.text);
});

test('when two plans race, both get the first write', async () => {
  const { client } = stubTable();
  const cache = new DynamoWebCache(client, 't', 'run-1');
  const winner = { status: 200, body: 'first', retrieved_at: 'a' };
  assert.deepEqual(await cache.putIfAbsent('r', winner), winner);
  assert.deepEqual(await cache.putIfAbsent('r', { status: 200, body: 'second', retrieved_at: 'b' }), winner);
});

test('failed responses are not cached', async () => {
  const { client, items } = stubTable();
  const deps: WebDeps = {
    fetch: (async () => new Response('', { status: 503 })) as typeof fetch,
    sleep: async () => {},
    now: () => new Date(),
    cache: new DynamoWebCache(client, 't', 'run-1'),
  };
  await fetchGovukPage('https://www.gov.uk/a', SETTINGS, deps);
  await searchGovuk('x', SETTINGS, deps);
  assert.equal(items.size, 0);
});

test('cache settings: both, neither, or an error', () => {
  const { client } = stubTable();
  assert.equal(webCacheFromEnv({}, client), undefined);
  assert.ok(webCacheFromEnv({ WEB_CACHE_TABLE: 't', WEB_CACHE_RUN_ID: 'r' }, client));
  assert.throws(() => webCacheFromEnv({ WEB_CACHE_TABLE: 't' }, client), /both/);
  assert.throws(() => webCacheFromEnv({ WEB_CACHE_RUN_ID: 'r' }, client), /both/);
});
