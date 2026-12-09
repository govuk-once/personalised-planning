import { join } from "node:path";
import { pathToFileURL } from "node:url";

export type LambdaHandler = (
  event: unknown,
  context: unknown
) => Promise<unknown>;

type HandlerModule = {
  handler?: LambdaHandler;
  default?: {
    handler: LambdaHandler;
  };
};

export async function loadServiceGraph(bundle: string): Promise<LambdaHandler> {
  process.env.LAMBDA_TASK_ROOT = bundle;

  const path = join(bundle, "dist", "lambda-handler.js");
  const url = pathToFileURL(path);
  const loaded = (await import(url.href)) as HandlerModule;
  const handler = loaded.handler ?? loaded.default?.handler;

  if (!handler) {
    const problem = `No handler in ${path}: run npm run local:prepare again`;

    throw new Error(problem);
  }

  return handler;
}

export function gatewayContext(toolName: string) {
  return {
    clientContext: {
      custom: {
        bedrockAgentCoreToolName: toolName,
      },
    },
  };
}
