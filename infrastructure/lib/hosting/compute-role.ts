import * as iam from "aws-cdk-lib/aws-iam";
import type * as lambda from "aws-cdk-lib/aws-lambda";
import type { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import { computeRoleName } from "../settings/resource-names.js";
import { amplifyPrincipal } from "./amplify-principal.js";

export function computeRole(
  scope: Construct,
  settings: CloneSettings,
  api: lambda.IFunction,
): iam.Role {
  const assumedBy = amplifyPrincipal(scope);

  const role = new iam.Role(scope, "ComputeRole", {
    roleName: computeRoleName(settings.prefix),
    description: "Next.js server: calls the Api",
    assumedBy,
  });

  api.grantInvoke(role);

  return role;
}
