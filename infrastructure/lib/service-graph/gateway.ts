import * as agentcore from "aws-cdk-lib/aws-bedrockagentcore";
import type * as lambda from "aws-cdk-lib/aws-lambda";
import { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import { gatewayLogGroupName } from "../settings/log-group-names.js";
import {
  gatewayLogSourceName,
  gatewayName,
} from "../settings/resource-names.js";
import { deliverLogs, deliverTraces } from "../shared/agentcore-deliveries.js";
import { oneYearLogGroup } from "../shared/one-year-log-group.js";
import { gatewayRole } from "./gateway-role.js";
import { serviceGraphTools } from "./tool-schemas.js";

export const TARGET_NAME = "govuk-graph-lambda-target";

function mcpProtocol(): agentcore.IGatewayProtocolConfig {
  const version = agentcore.MCPProtocolVersion.MCP_2025_03_26;

  return agentcore.GatewayProtocol.mcp({
    supportedVersions: [version],
  });
}

function addLogging(
  scope: Construct,
  settings: CloneSettings,
  gateway: agentcore.Gateway,
): void {
  const logging = new Construct(scope, "GatewayLogging");
  const name = gatewayLogGroupName(settings.prefix);
  const logGroup = oneYearLogGroup(logging, "Logs", name);
  const sourceName = gatewayLogSourceName(settings.prefix);

  const source = {
    scope: logging,
    name: sourceName,
    resourceArn: gateway.gatewayArn,
  };

  deliverLogs(source, "APPLICATION_LOGS", logGroup);
  deliverTraces(source);
}

export function serviceGraphGateway(
  scope: Construct,
  settings: CloneSettings,
  mcp: lambda.IFunction,
): agentcore.Gateway {
  const name = gatewayName(settings.prefix);
  const protocolConfiguration = mcpProtocol();
  const authorizerConfiguration = agentcore.GatewayAuthorizer.usingAwsIam();
  const toolSchema = serviceGraphTools();
  const role = gatewayRole(scope, settings, name);

  const gateway = new agentcore.Gateway(scope, "Gateway", {
    gatewayName: name,
    description: "Tools for service graph",
    protocolConfiguration,
    authorizerConfiguration,
    exceptionLevel: agentcore.GatewayExceptionLevel.DEBUG,
    role,
  });

  gateway.addLambdaTarget("Target", {
    gatewayTargetName: TARGET_NAME,
    description: "Service graph Lambda",
    lambdaFunction: mcp,
    toolSchema,
  });

  addLogging(scope, settings, gateway);

  return gateway;
}

export function gatewayUrlOf(gateway: agentcore.Gateway): string {
  const url = gateway.gatewayUrl;

  if (!url) {
    const problem = `${gateway.node.path} has no URL`;

    throw new Error(problem);
  }

  return url;
}
