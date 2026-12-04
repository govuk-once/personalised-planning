import { Duration } from "aws-cdk-lib";
import type * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import type { NodejsFunction } from "aws-cdk-lib/aws-lambda-nodejs";
import type { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import { apiFunctionName } from "../settings/resource-names.js";
import { nodeFunction } from "./node-function.js";

const TABLE_ACTIONS = [
  "dynamodb:PutItem",
  "dynamodb:GetItem",
  "dynamodb:UpdateItem",
  "dynamodb:Query",
];

export function apiFunction(
  scope: Construct,
  settings: CloneSettings,
  table: dynamodb.Table,
  worker: NodejsFunction,
): NodejsFunction {
  const functionName = apiFunctionName(settings.prefix);
  const timeout = Duration.seconds(15);

  const api = nodeFunction(scope, "Api", {
    functionName,
    description: "Starts and checks jobs",
    entry: "api-handler.ts",
    timeout,
    environment: {
      JOBS_TABLE: table.tableName,
      WORKER_FUNCTION_NAME: worker.functionName,
    },
  });

  table.grant(api, ...TABLE_ACTIONS);
  worker.grantInvoke(api);

  return api;
}
