// Prints the tool names a deployed MCP endpoint (an AgentCore Gateway URL) lists, one per line.
//
//   node --import tsx scripts/list_gateway_tools.ts <gateway-url>
//
// Used by scripts/experiments/smoke_arm.sh. Connects the way the planner does:
// streamable HTTP, no auth (the experiment gateways use authorizerType NONE).

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const url = process.argv[2];
if (!url) {
  console.error('usage: list_gateway_tools.ts <gateway-url>');
  process.exit(2);
}
const client = new Client({ name: 'smoke-arm', version: '1.0.0' });
await client.connect(new StreamableHTTPClientTransport(new URL(url)));
try {
  const names: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await client.listTools(cursor ? { cursor } : undefined);
    names.push(...page.tools.map(t => t.name));
    cursor = page.nextCursor;
  } while (cursor);
  console.log(names.sort().join('\n'));
} finally {
  await client.close();
}
