import * as iam from "aws-cdk-lib/aws-iam";
import type * as amplify from "aws-cdk-lib/aws-amplify";
import type * as logs from "aws-cdk-lib/aws-logs";
import type { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import { serviceRoleName } from "../settings/website-names.js";
import { amplifyPrincipal } from "./amplify-principal.js";

export function serviceRole(
  scope: Construct,
  settings: CloneSettings,
): iam.Role {
  const assumedBy = amplifyPrincipal(scope);

  return new iam.Role(scope, "ServiceRole", {
    roleName: serviceRoleName(settings.prefix),
    description: "Amplify: server logs, firewall check",
    assumedBy,
  });
}

export function allowServerLogs(
  role: iam.Role,
  logGroup: logs.ILogGroup,
): void {
  const describe = new iam.PolicyStatement({
    actions: ["logs:DescribeLogGroups"],
    resources: ["*"],
  });

  logGroup.grantWrite(role);
  role.addToPolicy(describe);
}

export function allowFirewallCheck(role: iam.Role, app: amplify.CfnApp): void {
  const getApp = new iam.PolicyStatement({
    actions: ["amplify:GetApp"],
    resources: [app.attrArn],
  });

  role.addToPolicy(getApp);
}
