import { Handler, Context } from "aws-lambda";
import {
  BedrockAgentCoreGatewayTargetHandler,
  StdioServerAdapterRequestHandler,
} from "@aws/run-mcp-servers-with-aws-lambda";

import { getDefaultEnvironment } from "@modelcontextprotocol/sdk/client/stdio.js";
import path from "path";

import { log } from "./tool-log.js";

type ToolResult = Record<string, unknown>;

type GatewayContext = {
  custom?: { bedrockAgentCoreToolName?: string };
};

// The child process gets only the SDK's default environment unless told otherwise,
// so the arm settings, trace ID and AWS credentials are passed explicitly.
const CHILD_ENV_NAMES = [
  "GRAPH_VARIANT",
  "GRAPH_BLOCK_STEP_BY_STEP",
  "WEB_ALLOWED_HOSTS",
  "WEB_CACHE_TABLE",
  "WEB_CACHE_RUN_ID",
  "_X_AMZN_TRACE_ID",
  "AWS_REGION",
  "AWS_DEFAULT_REGION",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "AWS_SESSION_TOKEN",
];

export function childEnv(env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const passed = CHILD_ENV_NAMES.flatMap(name => {
    const value = env[name];
    return value === undefined ? [] : [[name, value] as const];
  });

  return { ...getDefaultEnvironment(), ...Object.fromEntries(passed) };
}

const serverParams = {
  command: "node",
  args: [path.join(process.env.LAMBDA_TASK_ROOT ?? ".", "dist/graph-server.mjs")],
  // A getter, because the adapter starts a new child for every request and the
  // trace ID changes between requests.
  get env() {
    return childEnv();
  },
};

const requestHandler = new BedrockAgentCoreGatewayTargetHandler(
  new StdioServerAdapterRequestHandler(serverParams)
);

// The gateway names the tool it is calling in the client context.
function toolName(context: Context): string | undefined {
  const gateway = context.clientContext as unknown as GatewayContext | undefined;

  return gateway?.custom?.bedrockAgentCoreToolName;
}

export const handler: Handler = async (
  event: Record<string, unknown>,
  context: Context
): Promise<ToolResult> => {
  const tool = toolName(context);
  const startMs = Date.now();

  try {
    const result = (await requestHandler.handle(event, context)) as ToolResult;
    const answer = JSON.stringify(result);

    log("INFO", "Tool called", {
      tool,
      arguments: event,
      answer_chars: answer.length,
      ms: Date.now() - startMs,
    });

    return result;
  } catch (error) {
    log("ERROR", "Tool failed", {
      tool,
      arguments: event,
      error: String(error),
    });

    throw error;
  }
};
