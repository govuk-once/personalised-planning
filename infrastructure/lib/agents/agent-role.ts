import { Duration } from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import type { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import { type AgentName, constructId } from "../settings/names.js";
import { agentRoleName } from "../settings/resource-names.js";
import {
  agentCoreArn,
  agentCorePrincipal,
} from "../shared/agentcore-principal.js";

// The longest an AgentCore session can run; the agent's credentials last as long.
export const AGENT_LIFETIME = Duration.hours(8);

export function agentRole(
  scope: Construct,
  settings: CloneSettings,
  agent: AgentName,
  runtimeName: string
): iam.Role {
  const id = constructId(agent, "role");
  const runtimes = agentCoreArn(scope, "runtime", runtimeName);
  const assumedBy = agentCorePrincipal(scope, runtimes);

  return new iam.Role(scope, id, {
    roleName: agentRoleName(settings.prefix, agent),
    description: `Role for the ${agent} agent`,
    assumedBy,
    maxSessionDuration: AGENT_LIFETIME,
  });
}
