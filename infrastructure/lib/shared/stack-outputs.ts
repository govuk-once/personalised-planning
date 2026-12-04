import { CfnOutput } from "aws-cdk-lib";
import type { Construct } from "constructs";

export function addOutputs(
  scope: Construct,
  outputs: Record<string, string>,
): void {
  for (const [name, value] of Object.entries(outputs)) {
    new CfnOutput(scope, name, {
      value,
    });
  }
}
