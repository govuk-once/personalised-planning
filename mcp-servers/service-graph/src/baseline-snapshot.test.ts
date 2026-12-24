// Baseline snapshot of every graph tool's output, taken on the synced upstream code.
//
// Graph variants (src/graph-variants.ts) must leave the default graph unchanged, so
// these outputs must stay identical through that refactor. The test starts the real
// server over stdio and calls each tool, so it checks exactly what the planner gets.
//
// To rewrite the fixture on purpose (for example after a re-sync from upstream):
//   UPDATE_SNAPSHOTS=1 npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const fixturePath = join(root, 'src', '__fixtures__', 'baseline-snapshot.json');
const update = process.env.UPDATE_SNAPSHOTS === '1';

// No trigger_dates anywhere: deadline checks compare them with today's date.
const CALLS: { name: string; tool: string; args: Record<string, unknown> }[] = [
  { name: 'list_life_events', tool: 'list_life_events', args: {} },
  { name: 'plan_journey driving', tool: 'plan_journey', args: { life_event_ids: ['driving'] } },
  { name: 'plan_journey baby', tool: 'plan_journey', args: { life_event_ids: ['baby'] } },
  { name: 'get_service summary', tool: 'get_service', args: { service_id: 'dvsa-driving-test' } },
  { name: 'get_service full', tool: 'get_service', args: { service_id: 'dvsa-driving-test', provenance: 'full' } },
  { name: 'get_service unknown', tool: 'get_service', args: { service_id: 'no-such-service' } },
  { name: 'check_eligibility driving empty', tool: 'check_eligibility', args: { life_event_ids: ['driving'], user_context: {} } },
  {
    name: 'check_eligibility baby facts',
    tool: 'check_eligibility',
    args: {
      life_event_ids: ['baby'],
      user_context: { age: 30, nation: 'england', employment_status: 'employed', is_pregnant: true },
    },
  },
  { name: 'get_required_information driving', tool: 'get_required_information', args: { life_event_ids: ['driving'] } },
  {
    name: 'get_required_information baby facts',
    tool: 'get_required_information',
    args: { life_event_ids: ['baby'], known_facts: { age: 30, is_pregnant: true } },
  },
];

// Start the server with extra settings, call every tool, and return the outputs.
async function callAll(extraEnv: Record<string, string>): Promise<Record<string, unknown>> {
  const env = Object.fromEntries(
    Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined),
  );
  delete env.GRAPH_VARIANT;
  delete env.GRAPH_BLOCK_STEP_BY_STEP;
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--import', 'tsx', join(root, 'src', 'graph-server.ts')],
    cwd: root,
    // The SDK's default child env drops TMPDIR, which tsx needs for its cache.
    env: { ...env, ...extraEnv },
    stderr: 'pipe',
  });
  let stderr = '';
  transport.stderr?.on('data', chunk => { stderr += chunk; });

  const client = new Client({ name: 'baseline-snapshot-test', version: '1.0.0' });
  try {
    await client.connect(transport);
  } catch (err) {
    throw new Error(`graph server didn't start: ${err}\n${stderr}`);
  }

  const actual: Record<string, unknown> = {};
  try {
    for (const call of CALLS) {
      const result = await client.callTool({ name: call.tool, arguments: call.args });
      actual[call.name] = result.content;
    }
  } finally {
    await client.close();
  }
  return actual;
}

function assertMatches(actual: Record<string, unknown>): void {
  const expected = JSON.parse(readFileSync(fixturePath, 'utf8'));
  assert.deepEqual(Object.keys(actual), Object.keys(expected), 'snapshot call names changed');
  for (const name of Object.keys(expected)) {
    assert.deepEqual(actual[name], expected[name], `output changed for: ${name}`);
  }
}

test('graph tool outputs match the baseline snapshot', async () => {
  const actual = await callAll({});

  if (update || !existsSync(fixturePath)) {
    mkdirSync(dirname(fixturePath), { recursive: true });
    writeFileSync(fixturePath, `${JSON.stringify(actual, null, 2)}\n`);
    if (!update) assert.fail(`No fixture yet; wrote ${fixturePath}. Run again to compare.`);
    return;
  }
  assertMatches(actual);
});

test('with blocking set to false, outputs still match the baseline snapshot', async () => {
  assertMatches(await callAll({ GRAPH_VARIANT: 'baseline', GRAPH_BLOCK_STEP_BY_STEP: 'false' }));
});
