import { Stack } from "aws-cdk-lib";
import type * as agentcore from "aws-cdk-lib/aws-bedrockagentcore";
import * as iam from "aws-cdk-lib/aws-iam";

import { runtimeLogGroupNames } from "../settings/log-group-names.js";
import { idsOf } from "../settings/names.js";
import { logGroupArn } from "../shared/log-group-arn.js";

const LOG_WRITES = [
  "logs:CreateLogGroup",
  "logs:CreateLogStream",
  "logs:PutLogEvents",
];

const WORKLOAD_TOKENS = [
  "bedrock-agentcore:GetWorkloadAccessToken",
  "bedrock-agentcore:GetWorkloadAccessTokenForJWT",
  "bedrock-agentcore:GetWorkloadAccessTokenForUserId",
];

function denyAllBut(actions: string[], own: string[]): iam.PolicyStatement {
  return new iam.PolicyStatement({
    effect: iam.Effect.DENY,
    actions,
    notResources: own,
  });
}

function ownLogGroups(stack: Stack, runtimeName: string): string[] {
  const names = runtimeLogGroupNames(runtimeName);
  const groups = logGroupArn(stack, names);

  return [groups];
}

function ownIdentity(stack: Stack, runtimeName: string): string[] {
  const identities = idsOf(runtimeName);

  const directory = stack.formatArn({
    service: "bedrock-agentcore",
    resource: "workload-identity-directory",
    resourceName: "default",
  });

  return [directory, `${directory}/workload-identity/${identities}`];
}

export function keepAgentToItself(
  runtime: agentcore.Runtime,
  runtimeName: string,
): void {
  const stack = Stack.of(runtime);
  const logs = ownLogGroups(stack, runtimeName);
  const identity = ownIdentity(stack, runtimeName);

  const ownLogsOnly = denyAllBut(LOG_WRITES, logs);
  const ownTokenOnly = denyAllBut(WORKLOAD_TOKENS, identity);

  runtime.addToRolePolicy(ownLogsOnly);
  runtime.addToRolePolicy(ownTokenOnly);
}
