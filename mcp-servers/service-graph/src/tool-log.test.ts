// Tool calls are logged with what they returned (spec: graph-variants, "Tool calls are
// logged with what they returned").

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { logged } from './logged-tool.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const TRACE = 'Root=1-67891233-abcdef012345678912345678;Parent=53995c3f42cd8ad8;Sampled=1';
const TRACE_ID = '67891233abcdef012345678912345678';

function parse(lines: string[]) {
  return lines.filter(line => line.startsWith('{')).map(line => JSON.parse(line));
}

test('the server logs one entry per tool call, to stderr, with what it returned', async () => {
  const env = Object.fromEntries(
    Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined),
  );
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--import', 'tsx', join(root, 'src', 'graph-server.ts')],
    cwd: root,
    env: { ...env, GRAPH_VARIANT: 'baseline', GRAPH_BLOCK_STEP_BY_STEP: 'false', _X_AMZN_TRACE_ID: TRACE },
    stderr: 'pipe',
  });
  let stderr = '';
  transport.stderr?.on('data', chunk => { stderr += chunk; });

  const client = new Client({ name: 'tool-log-test', version: '1.0.0' });
  await client.connect(transport);
  await client.callTool({ name: 'plan_journey', arguments: { life_event_ids: ['driving'] } });
  await client.callTool({ name: 'get_service', arguments: { service_id: 'dvsa-driving-test' } });
  await client.callTool({ name: 'get_service', arguments: { service_id: 'no-such-service' } });
  await client.close();

  const entries = parse(stderr.split('\n')).filter(e => e.message === 'Graph tool returned');
  assert.equal(entries.length, 3);

  const [journey, service, missing] = entries;
  assert.equal(journey.tool, 'plan_journey');
  assert.deepEqual(journey.arguments, { life_event_ids: ['driving'] });
  assert.equal(journey.returned.length, 7);
  assert.ok(journey.returned.includes('dvsa-driving-test'));
  assert.deepEqual(service.returned, ['dvsa-driving-test']);
  assert.deepEqual(missing.returned, []);

  for (const entry of entries) {
    assert.equal(entry.level, 'INFO');
    assert.equal(entry.variant, 'baseline');
    assert.equal(entry.block_step_by_step, false);
    assert.equal(entry.trace_id, TRACE_ID);
    assert.equal(typeof entry.ms, 'number');
  }
});

test('a failed call logs the error and re-throws', async () => {
  const lines: string[] = [];
  const failing = logged('plan_journey', async () => { throw new Error('boom'); }, line => lines.push(line));

  await assert.rejects(failing({ life_event_ids: ['driving'] }), /boom/);

  const [entry] = parse(lines);
  assert.equal(lines.length, 1);
  assert.equal(entry.level, 'ERROR');
  assert.equal(entry.tool, 'plan_journey');
  assert.deepEqual(entry.arguments, { life_event_ids: ['driving'] });
  assert.equal(entry.error, 'Error: boom');
  assert.equal(entry.variant, 'baseline');
  assert.equal('returned' in entry, false);
});

test('a successful call passes on only the content', async () => {
  const lines: string[] = [];
  const ok = logged('get_service', async () => ({ content: [{ type: 'text', text: 'x' }], returned: ['a'] }), line => lines.push(line));

  assert.deepEqual(await ok({}), { content: [{ type: 'text', text: 'x' }] });
  assert.deepEqual(parse(lines)[0].returned, ['a']);
});
