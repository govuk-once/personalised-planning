// Tools registered by variant (spec: web-baseline-tools, "Web-only tool set"; graph-variants,
// "Variants can be combined in order").

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const GRAPH_TOOLS = ['check_eligibility', 'get_required_information', 'get_service', 'list_life_events', 'plan_journey'];
const WEB_TOOLS = ['fetch_govuk_page', 'search_govuk'];

async function listTools(variant: string): Promise<string[]> {
  const env = Object.fromEntries(
    Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined),
  );
  const client = new Client({ name: 'tool-registration-test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: ['--import', 'tsx', join(root, 'src', 'graph-server.ts')],
    cwd: root,
    env: { ...env, GRAPH_VARIANT: variant },
    stderr: 'pipe',
  }));
  try {
    return (await client.listTools()).tools.map(tool => tool.name).sort();
  } finally {
    await client.close();
  }
}

test('web-only exposes exactly the two web tools', async () => {
  assert.deepEqual(await listTools('web-only'), WEB_TOOLS);
});

test('baseline exposes the graph tools and no web tools', async () => {
  assert.deepEqual(await listTools('baseline'), GRAPH_TOOLS);
});

test('a list registers the union of its variants\' tools', async () => {
  assert.deepEqual(await listTools('baseline,web-only'), [...GRAPH_TOOLS, ...WEB_TOOLS].sort());
});
