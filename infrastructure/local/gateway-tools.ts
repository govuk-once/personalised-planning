import { TARGET_NAME } from "#lib/service-graph/gateway.js";
import type { GatewaySchema } from "#lib/service-graph/schema-types.js";
import {
  serviceGraphToolList,
  type Tool,
} from "#lib/service-graph/tool-schemas.js";

type GatewayTool = Tool<GatewaySchema>;

function underGatewayName(tool: GatewayTool): GatewayTool {
  const name = `${TARGET_NAME}___${tool.name}`;

  return {
    ...tool,
    name,
  };
}

export function gatewayTools(): GatewayTool[] {
  const tools = serviceGraphToolList();

  return tools.map(underGatewayName);
}
