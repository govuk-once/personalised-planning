import { readFileSync } from "node:fs";

import * as agentcore from "aws-cdk-lib/aws-bedrockagentcore";

import { mapValues } from "../shared/records.js";
import { gatewaySchema } from "./gateway-schema.js";
import type { GatewaySchema, ServerSchema } from "./schema-types.js";

export type Tool<Schema> = {
  name: string;
  description: string;
  inputSchema: Schema;
};

function toItems(schema: GatewaySchema) {
  if (!schema.items) {
    return undefined;
  }

  return toDefinition(schema.items);
}

function toProperties(schema: GatewaySchema) {
  if (!schema.properties) {
    return undefined;
  }

  return mapValues(schema.properties, toDefinition);
}

function toDefinition(schema: GatewaySchema): agentcore.SchemaDefinition {
  const type = agentcore.SchemaDefinitionType.of(schema.type);
  const items = toItems(schema);
  const properties = toProperties(schema);

  return {
    type,
    description: schema.description,
    items,
    properties,
    required: schema.required,
  };
}

function toTool(tool: Tool<GatewaySchema>): agentcore.ToolDefinition {
  const inputSchema = toDefinition(tool.inputSchema);

  return {
    name: tool.name,
    description: tool.description,
    inputSchema,
  };
}

function forGateway(tool: Tool<ServerSchema>): Tool<GatewaySchema> {
  const inputSchema = gatewaySchema(tool.inputSchema);

  return {
    ...tool,
    inputSchema,
  };
}

export function serverToolList(): Tool<ServerSchema>[] {
  const url = new URL("./tool-schemas.json", import.meta.url);
  const text = readFileSync(url, "utf8");

  return JSON.parse(text) as Tool<ServerSchema>[];
}

export function serviceGraphToolList(): Tool<GatewaySchema>[] {
  const tools = serverToolList();

  return tools.map(forGateway);
}

export function serviceGraphTools(): agentcore.ToolSchema {
  const tools = serviceGraphToolList();
  const definitions = tools.map(toTool);

  return agentcore.ToolSchema.fromInline(definitions);
}
