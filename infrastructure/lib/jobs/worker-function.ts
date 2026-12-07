import { Duration } from "aws-cdk-lib";
import type * as agentcore from "aws-cdk-lib/aws-bedrockagentcore";
import type * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import type { NodejsFunction } from "aws-cdk-lib/aws-lambda-nodejs";
import type { Construct } from "constructs";

import {
  MAX_EVENT_AGE_SECONDS,
  WORKER_TIMEOUT_SECONDS,
} from "#backend/timing.js";

import type { CloneSettings } from "../settings/clone-settings.js";
import { DEFAULT_ENDPOINT } from "../settings/names.js";
import { workerFunctionName } from "../settings/resource-names.js";
import { nodeFunction } from "./node-function.js";

const MAX_WORKERS = 100;

const PREVIEW_WORKERS = 10;

export type Agents = {
  planner: agentcore.IBedrockAgentRuntime;
  conversation: agentcore.IBedrockAgentRuntime;
};

function workerEnvironment(
  settings: CloneSettings,
  table: dynamodb.Table,
  agents: Agents,
) {
  return {
    JOBS_TABLE: table.tableName,
    LOCAL_MODE: "false",
    AGENT_RUNTIME_ARN: agents.planner.agentRuntimeArn,
    AGENT_ENDPOINT_NAME: DEFAULT_ENDPOINT,
    CHAT_AGENT_RUNTIME_ARN: agents.conversation.agentRuntimeArn,
    CHAT_AGENT_ENDPOINT_NAME: DEFAULT_ENDPOINT,
    QUICK_REPLIES: settings.quickReplies,
  };
}

function workersFor(settings: CloneSettings): number {
  if (settings.preview === "") {
    return MAX_WORKERS;
  }

  return PREVIEW_WORKERS;
}

export function workerFunction(
  scope: Construct,
  settings: CloneSettings,
  table: dynamodb.Table,
  agents: Agents,
): NodejsFunction {
  const functionName = workerFunctionName(settings.prefix);
  const timeout = Duration.seconds(WORKER_TIMEOUT_SECONDS);
  const maxEventAge = Duration.seconds(MAX_EVENT_AGE_SECONDS);
  const environment = workerEnvironment(settings, table, agents);
  const reservedConcurrentExecutions = workersFor(settings);

  const worker = nodeFunction(scope, "Worker", {
    functionName,
    description: "Runs one job",
    entry: "worker-handler.ts",
    timeout,
    environment,
    reservedConcurrentExecutions,
  });

  worker.configureAsyncInvoke({
    retryAttempts: 0,
    maxEventAge,
  });

  agents.planner.grantInvokeRuntime(worker);
  agents.conversation.grantInvokeRuntime(worker);
  table.grant(worker, "dynamodb:UpdateItem");

  return worker;
}
