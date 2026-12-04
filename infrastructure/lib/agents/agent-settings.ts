import { Fn, RemovalPolicy, SecretValue, Stack } from "aws-cdk-lib";
import * as secrets from "aws-cdk-lib/aws-secretsmanager";
import type { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import { agentSettingsName } from "../settings/agent-names.js";
import { mapValues } from "../shared/records.js";

function stackSuffix(scope: Construct): string {
  const stackId = Stack.of(scope).stackId;
  const idParts = Fn.split("/", stackId);
  const uuid = Fn.select(2, idParts);
  const uuidParts = Fn.split("-", uuid);

  return Fn.select(0, uuidParts);
}

export function agentSettingsValues(gatewayUrl: string) {
  return {
    MCP_MODE: "remote",
    GRAPH_GATEWAY_URL: gatewayUrl,
    GRAPH_GATEWAY_AUTH: "aws_iam",
  };
}

function plainText(value: string): SecretValue {
  return SecretValue.unsafePlainText(value);
}

export function agentSettings(
  scope: Construct,
  settings: CloneSettings,
  gatewayUrl: string,
): secrets.Secret {
  const suffix = stackSuffix(scope);
  const values = agentSettingsValues(gatewayUrl);
  const secretObjectValue = mapValues(values, plainText);
  const secretName = agentSettingsName(settings.prefix, suffix);

  return new secrets.Secret(scope, "AgentSettings", {
    secretName,
    description: "Where the gateway is",
    secretObjectValue,
    removalPolicy: RemovalPolicy.DESTROY,
  });
}
