import { Stack } from "aws-cdk-lib";
import type * as agentcore from "aws-cdk-lib/aws-bedrockagentcore";
import * as iam from "aws-cdk-lib/aws-iam";
import type * as secrets from "aws-cdk-lib/aws-secretsmanager";

export type AgentAccess = {
  model: string;
  secret: secrets.ISecret;
  gateway: agentcore.IGateway;
};

const INVOKE = [
  "bedrock:InvokeModel",
  "bedrock:InvokeModelWithResponseStream",
  "bedrock:CountTokens",
];

function invokeClaude(
  runtime: agentcore.Runtime,
  model: string,
): iam.PolicyStatement[] {
  const stack = Stack.of(runtime);

  const profile = stack.formatArn({
    service: "bedrock",
    region: "*",
    resource: "inference-profile",
    resourceName: model,
  });

  const models = stack.formatArn({
    service: "bedrock",
    region: "*",
    account: "",
    resource: "foundation-model",
    resourceName: "anthropic.*",
  });

  const throughTheProfile = new iam.PolicyStatement({
    actions: INVOKE,
    resources: [profile],
  });

  const modelsBehindIt = new iam.PolicyStatement({
    actions: INVOKE,
    resources: [models],
    conditions: {
      StringLike: {
        "bedrock:InferenceProfileArn": profile,
      },
    },
  });

  return [throughTheProfile, modelsBehindIt];
}

export function grantAgent(
  runtime: agentcore.Runtime,
  access: AgentAccess,
): void {
  const claude = invokeClaude(runtime, access.model);

  for (const statement of claude) {
    runtime.addToRolePolicy(statement);
  }
  access.secret.grantRead(runtime);
  access.gateway.grantInvoke(runtime);
}
