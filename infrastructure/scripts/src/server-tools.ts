import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

import type { ServerSchema } from "#lib/service-graph/schema-types.js";
import type { Tool } from "#lib/service-graph/tool-schemas.js";
import {
  INFRASTRUCTURE_DIR,
  SERVICE_GRAPH_DIR,
  SERVICE_GRAPH_SERVER,
} from "#lib/settings/paths.js";

type Listed = {
  name: string;
  description?: string;
  inputSchema: unknown;
};

const TSX = join(INFRASTRUCTURE_DIR, "node_modules", ".bin", "tsx");

function asTool(listed: Listed): Tool<ServerSchema> {
  return {
    name: listed.name,
    description: listed.description ?? "",
    inputSchema: listed.inputSchema as ServerSchema,
  };
}

export async function serverTools(): Promise<Tool<ServerSchema>[]> {
  const client = new Client({
    name: "pp-infrastructure",
    version: "1.0.0",
  });

  const transport = new StdioClientTransport({
    command: TSX,
    args: [SERVICE_GRAPH_SERVER],
    cwd: SERVICE_GRAPH_DIR,
    stderr: "ignore",
  });

  await client.connect(transport);

  try {
    const listed = await client.listTools();

    return listed.tools.map(asTool);
  } finally {
    await client.close();
  }
}
