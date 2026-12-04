import { Stack } from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import type { IConstruct } from "constructs";

import { idsOf } from "../settings/names.js";

export function agentCoreArn(
  scope: IConstruct,
  resource: "runtime" | "gateway",
  name: string,
): string {
  const stack = Stack.of(scope);
  const resourceName = idsOf(name);

  return stack.formatArn({
    service: "bedrock-agentcore",
    resource,
    resourceName,
  });
}

export function agentCorePrincipal(
  scope: IConstruct,
  sourceArn: string,
): iam.ServicePrincipal {
  const stack = Stack.of(scope);

  return new iam.ServicePrincipal("bedrock-agentcore.amazonaws.com", {
    conditions: {
      StringEquals: {
        "aws:SourceAccount": stack.account,
      },
      ArnLike: {
        "aws:SourceArn": sourceArn,
      },
    },
  });
}
