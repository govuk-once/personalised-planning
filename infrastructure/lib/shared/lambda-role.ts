import * as iam from "aws-cdk-lib/aws-iam";
import type * as logs from "aws-cdk-lib/aws-logs";
import type { Construct } from "constructs";

export function lambdaRole(
  scope: Construct,
  id: string,
  functionName: string,
  logGroup: logs.ILogGroup,
): iam.Role {
  const assumedBy = new iam.ServicePrincipal("lambda.amazonaws.com");
  const roleId = `${id}Role`;

  const role = new iam.Role(scope, roleId, {
    roleName: functionName,
    description: `Role for the ${functionName} Lambda`,
    assumedBy,
  });

  logGroup.grantWrite(role);

  return role;
}
