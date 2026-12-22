// The gateway tool schemas in agentcore/tool-schemas/ match the tools the server registers
// (spec: arm-deployment, "Tool names match the prompt"), and the cut-down schema keeps
// only what a gateway accepts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gatewaySchema } from '../scripts/export_tool_schemas.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const schemas = join(root, '..', '..', 'agentcore', 'tool-schemas');

function exported(variant: string): Array<{ name: string }> {
  const out = join(mkdtempSync(join(tmpdir(), 'tool-schemas-')), 'out.json');
  execFileSync(process.execPath, ['--import', 'tsx', join(root, 'scripts', 'export_tool_schemas.ts'), variant, out], {
    cwd: root,
    stdio: 'pipe',
  });
  return JSON.parse(readFileSync(out, 'utf8'));
}

const checkedIn = (file: string) => JSON.parse(readFileSync(join(schemas, file), 'utf8')) as Array<{ name: string }>;

test('web.json is exactly what the server exports for web-only', () => {
  assert.deepEqual(checkedIn('web.json'), exported('web-only'));
});

test("graph.json has the baseline variant's tool names", () => {
  // graph.json is replaced with production's schema (export_live_schema.sh), so only names are compared.
  assert.deepEqual(checkedIn('graph.json').map(t => t.name).sort(), exported('baseline').map(t => t.name));
});

test('the gateway schema keeps type, description, properties, required and items only', () => {
  const schema = gatewaySchema({
    $schema: 'http://json-schema.org/draft-07/schema#',
    type: 'object',
    additionalProperties: false,
    properties: {
      mode: { type: 'string', enum: ['a', 'b'], description: 'How.' },
      ids: { type: 'array', items: { type: 'string', minLength: 1 } },
      maybe: { anyOf: [{ type: 'number' }, { type: 'null' }], description: 'Optional.' },
      nullable: { type: ['integer', 'null'] },
    },
    required: ['mode'],
  });
  assert.deepEqual(schema, {
    type: 'object',
    properties: {
      mode: { type: 'string', description: 'How. One of: a, b.' },
      ids: { type: 'array', items: { type: 'string' } },
      maybe: { type: 'number', description: 'Optional.' },
      nullable: { type: 'integer' },
    },
    required: ['mode'],
  });
});
