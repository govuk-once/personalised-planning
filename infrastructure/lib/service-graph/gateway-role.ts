import * as iam from "aws-cdk-lib/aws-iam";
import type { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import { gatewayRoleName } from "../settings/resource-names.js";
import {
  agentCoreArn,
  agentCorePrincipal,
} from "../shared/agentcore-principal.js";

export function gatewayRole(
  scope: Construct,
  settings: CloneSettings,
  gatewayName: string,
): iam.Role {
  const gateways = agentCoreArn(scope, "gateway", gatewayName);
  const assumedBy = agentCorePrincipal(scope, gateways);
  const roleName = gatewayRoleName(settings.prefix);

  return new iam.Role(scope, "GatewayRole", {
    roleName,
    description: "Calls the service graph Lambda",
    assumedBy,
  });
}
