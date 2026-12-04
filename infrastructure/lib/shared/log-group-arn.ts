import { ArnFormat, Stack } from "aws-cdk-lib";
import type { IConstruct } from "constructs";

export function logGroupArn(scope: IConstruct, logGroupName: string): string {
  const stack = Stack.of(scope);

  return stack.formatArn({
    service: "logs",
    resource: "log-group",
    resourceName: logGroupName,
    arnFormat: ArnFormat.COLON_RESOURCE_NAME,
  });
}

export function logGroupAndStreams(
  scope: IConstruct,
  logGroupName: string,
): string[] {
  const arn = logGroupArn(scope, logGroupName);

  return [arn, `${arn}:*`];
}
