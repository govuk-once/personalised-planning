// Writes the gateway tool schema for a graph variant, from the tools the server registers.
//
//   node --import tsx scripts/export_tool_schemas.ts <variant> <out.json>
//
// The output is the inline tool schema an AgentCore Gateway Lambda target takes
// (`[{name, description, inputSchema}]`). A gateway schema accepts only `type`,
// `description`, `properties`, `required` and `items`, so other JSON Schema keys
// (`$schema`, `additionalProperties`, `enum`, defaults and the like) are dropped;
// an `enum` is kept in the description instead, so the model still sees the values.
// The server still validates every argument against its full schema.

import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

type Schema = Record<string, unknown>;

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** A JSON Schema cut down to what a gateway tool schema accepts. */
export function gatewaySchema(schema: Schema): Schema {
  let type = schema.type;
  if (Array.isArray(type)) type = type.find(t => t !== 'null') ?? 'string';
  if (type === undefined && Array.isArray(schema.anyOf)) {
    const first = (schema.anyOf as Schema[]).find(s => s.type !== 'null');
    if (first) return gatewaySchema({ ...first, description: schema.description ?? first.description });
  }
  const out: Schema = { type: type ?? 'string' };
  let description = typeof schema.description === 'string' ? schema.description : undefined;
  if (Array.isArray(schema.enum)) {
    const values = `One of: ${schema.enum.map(String).join(', ')}.`;  // as the production gateway writes it
    description = description ? `${description} ${values}` : values;
  }
  if (description) out.description = description;
  if (schema.properties && typeof schema.properties === 'object') {
    out.properties = Object.fromEntries(
      Object.entries(schema.properties as Record<string, Schema>).map(([k, v]) => [k, gatewaySchema(v)]),
    );
  }
  if (Array.isArray(schema.required) && schema.required.length) out.required = schema.required;
  if (schema.items && typeof schema.items === 'object') out.items = gatewaySchema(schema.items as Schema);
  return out;
}

async function main(): Promise<void> {
  const [variant, outPath] = process.argv.slice(2);
  if (!variant || !outPath) {
    console.error('usage: export_tool_schemas.ts <variant> <out.json>');
    process.exit(2);
  }
  const env = Object.fromEntries(
    Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined),
  );
  const client = new Client({ name: 'export-tool-schemas', version: '1.0.0' });
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: ['--import', 'tsx', join(root, 'src', 'graph-server.ts')],
    cwd: root,
    env: { ...env, GRAPH_VARIANT: variant },
    stderr: 'pipe',
  }));
  try {
    const { tools } = await client.listTools();
    const schemas = tools
      .map(tool => ({
        name: tool.name,
        description: tool.description ?? '',
        inputSchema: gatewaySchema(tool.inputSchema as Schema),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    writeFileSync(outPath, JSON.stringify(schemas, null, 2) + '\n');
    console.error(`wrote ${schemas.length} tools for ${variant} to ${outPath}: ${schemas.map(s => s.name).join(', ')}`);
  } finally {
    await client.close();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
