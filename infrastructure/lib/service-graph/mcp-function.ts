import { Duration } from "aws-cdk-lib";
import * as lambda from "aws-cdk-lib/aws-lambda";
import type { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import { lambdaLogGroupName } from "../settings/log-group-names.js";
import { mcpFunctionName } from "../settings/resource-names.js";
import { lambdaRole } from "../shared/lambda-role.js";
import { ARCHITECTURE, NODE_RUNTIME } from "../shared/lambda-platform.js";
import { oneYearLogGroup } from "../shared/one-year-log-group.js";
import { mcpBundle } from "./mcp-bundle.js";

export function mcpFunction(
  scope: Construct,
  settings: CloneSettings,
): lambda.Function {
  const functionName = mcpFunctionName(settings.prefix);
  const logGroupName = lambdaLogGroupName(functionName);
  const logGroup = oneYearLogGroup(scope, "McpLogs", logGroupName);
  const code = mcpBundle();
  const role = lambdaRole(scope, "Mcp", functionName, logGroup);

  return new lambda.Function(scope, "Mcp", {
    functionName,
    description: "Service graph MCP server",
    runtime: NODE_RUNTIME,
    architecture: ARCHITECTURE,
    tracing: lambda.Tracing.ACTIVE,
    handler: "dist/lambda-handler.handler",
    code,
    memorySize: 512,
    timeout: Duration.seconds(60),
    role,
    logGroup,
  });
}
