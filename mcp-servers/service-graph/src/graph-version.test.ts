// Graph version reported at startup (spec: graph-variants, "Graph version reported at
// startup").

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { graphVersion, loadUpstream } from './graph-version.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const upstream = JSON.parse(readFileSync(join(root, 'src', 'UPSTREAM.json'), 'utf8'));

test('version recorded: the hash and the commit', () => {
  assert.deepEqual(graphVersion({ graph_data_sha256: 'abc123', commit: 'efabc96' }), {
    graph_version: 'sha256:abc123',
    upstream_commit: 'efabc96',
  });
});

test('upstream commit not known: the hash, and the commit as unknown', () => {
  assert.deepEqual(graphVersion({ graph_data_sha256: 'abc123', commit: null }), {
    graph_version: 'sha256:abc123',
    upstream_commit: 'unknown',
  });
});

test('no version file: the version as unknown', () => {
  assert.deepEqual(graphVersion(undefined), { graph_version: 'unknown', upstream_commit: 'unknown' });
});

test('UPSTREAM.json is loaded', async () => {
  assert.equal((await loadUpstream())?.graph_data_sha256, upstream.graph_data_sha256);
});

test('the built graph-server.mjs logs the version first', () => {
  // Run the graph-server half of the real build:lambda command, into a temporary folder.
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const command = (pkg.scripts['build:lambda'] as string).split('&&').find(part => part.includes('graph-server.ts'))!;
  const outfile = join(mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), 'graph-server-')), 'graph-server.mjs');
  execSync(command.replace('--outfile=dist/graph-server.mjs', `--outfile=${outfile} --log-level=warning`), {
    cwd: root,
    env: { ...process.env, PATH: `${join(root, 'node_modules', '.bin')}:${process.env.PATH}` },
    stdio: 'pipe',
  });

  const run = spawnSync(process.execPath, [outfile], {
    input: '',
    env: { ...process.env, GRAPH_VARIANT: 'baseline', GRAPH_BLOCK_STEP_BY_STEP: 'true' },
    encoding: 'utf8',
  });

  const first = JSON.parse(run.stderr.split('\n')[0]);
  assert.equal(first.message, 'Graph server started');
  assert.equal(first.graph_version, `sha256:${upstream.graph_data_sha256}`);
  assert.equal(first.upstream_commit, 'unknown');
  assert.equal(first.variant, 'baseline');
  assert.equal(first.block_step_by_step, true);
});
