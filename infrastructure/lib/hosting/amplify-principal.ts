import { Stack } from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import type { Construct } from "constructs";

export function amplifyPrincipal(scope: Construct): iam.ServicePrincipal {
  const account = Stack.of(scope).account;

  return new iam.ServicePrincipal("amplify.amazonaws.com", {
    conditions: {
      StringEquals: {
        "aws:SourceAccount": account,
      },
    },
  });
}
