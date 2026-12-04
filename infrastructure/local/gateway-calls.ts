import { type LambdaHandler, gatewayContext } from "./service-graph-lambda.js";

type Call = {
  name: string;
  arguments?: Record<string, unknown>;
};

type ToolResult = {
  content: {
    type: string;
    text: string;
  }[];
  isError?: boolean;
};

function messageOf(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

function failure(error: unknown): ToolResult {
  const text = messageOf(error);

  return {
    content: [
      {
        type: "text",
        text,
      },
    ],
    isError: true,
  };
}

export async function callTool(
  lambda: LambdaHandler,
  call: Call,
): Promise<ToolResult> {
  const started = Date.now();
  const context = gatewayContext(call.name);
  const event = call.arguments ?? {};

  try {
    const result = (await lambda(event, context)) as ToolResult;
    const took = Date.now() - started;
    const timing = `${call.name}: ${took} ms`;

    console.log(timing);

    return result;
  } catch (error) {
    const failed = `${call.name}: failed`;

    console.error(failed, error);

    return failure(error);
  }
}
