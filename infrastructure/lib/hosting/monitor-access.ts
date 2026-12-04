import { Stack } from "aws-cdk-lib";
import type { Construct } from "constructs";

export function monitorArn(scope: Construct, name: string): string {
  const stack = Stack.of(scope);

  return stack.formatArn({
    service: "rum",
    resource: "appmonitor",
    resourceName: name,
  });
}

export function anyoneMaySend(scope: Construct, arn: string): string {
  const stack = Stack.of(scope);

  const statement = {
    Effect: "Allow",
    Principal: "*",
    Action: "rum:PutRumEvents",
    Resource: arn,
  };

  return stack.toJsonString({
    Version: "2012-10-17",
    Statement: [statement],
  });
}
