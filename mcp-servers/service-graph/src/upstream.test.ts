import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const upstream = JSON.parse(readFileSync(join(root, 'src/UPSTREAM.json'), 'utf8'));

test('graph data hash matches UPSTREAM.json', () => {
  const data = readFileSync(join(root, 'src/graph-data.ts'));
  const hash = createHash('sha256').update(data).digest('hex');

  assert.equal(
    hash,
    upstream.graph_data_sha256,
    'graph-data.ts changed without UPSTREAM.json being updated (see the sync steps in the README)',
  );
});

test('every upstream file exists here', () => {
  for (const file of upstream.upstream_files) {
    assert.ok(existsSync(join(root, file)), `${file} is listed in UPSTREAM.json but missing`);
  }
});

test('locally changed files are upstream files', () => {
  for (const file of Object.keys(upstream.changed_locally)) {
    assert.ok(upstream.upstream_files.includes(file), `${file} is not an upstream file`);
  }
});
