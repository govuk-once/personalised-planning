import type { IncomingMessage, ServerResponse } from "node:http";

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

import { MCP_PATH } from "./ports.js";
import { callTool } from "./gateway-calls.js";
import { gatewayTools } from "./gateway-tools.js";
import type { LambdaHandler } from "./service-graph-lambda.js";

const SERVER_INFO = {
  name: "pp-local-service-graph",
  version: "1.0.0",
};

type CallRequest = {
  params: Parameters<typeof callTool>[1];
};

function mcpServer(lambda: LambdaHandler): Server {
  const tools = gatewayTools();
  const capabilities = {
    tools: {},
  };

  const server = new Server(SERVER_INFO, {
    capabilities,
  });

  async function listTools() {
    return {
      tools,
    };
  }

  async function answerCall(request: CallRequest) {
    return callTool(lambda, request.params);
  }

  server.setRequestHandler(ListToolsRequestSchema, listTools);
  server.setRequestHandler(CallToolRequestSchema, answerCall);

  return server;
}

export async function answer(
  lambda: LambdaHandler,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  if (request.method !== "POST" || request.url !== MCP_PATH) {
    response.writeHead(405).end();

    return;
  }

  const server = mcpServer(lambda);

  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  function closeServer(): void {
    const closing = server.close();

    closing.catch(reportFailure);
  }

  response.on("close", closeServer);

  await server.connect(transport);
  await transport.handleRequest(request, response);
}

export function reportFailure(error: unknown): void {
  console.error("The gateway stand-in failed:", error);
}
