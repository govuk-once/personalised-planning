import { Duration } from "aws-cdk-lib";
import * as agentcore from "aws-cdk-lib/aws-bedrockagentcore";
import type * as ecr from "aws-cdk-lib/aws-ecr";
import type { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import { type AgentName, constructId, runtimeName } from "../settings/names.js";
import { keepAgentToItself } from "./agent-boundaries.js";
import { AGENT_LIFETIME, agentRole } from "./agent-role.js";
import { keepRuntimeLogs, runtimeLogging } from "./runtime-logging.js";

export type AgentProps = {
  settings: CloneSettings;
  agent: AgentName;
  description: string;
  repository: ecr.IRepository;
  imageTag: string;
  environment: Record<string, string>;
};

// A session stops after 15 minutes without a request, or at AGENT_LIFETIME.
const LIFECYCLE = {
  idleRuntimeSessionTimeout: Duration.minutes(15),
  maxLifetime: AGENT_LIFETIME,
};

export function agentRuntime(
  scope: Construct,
  props: AgentProps
): agentcore.Runtime {
  const { settings, agent } = props;
  const name = runtimeName(settings.prefix, agent);
  const id = constructId(agent, "runtime");
  const executionRole = agentRole(scope, settings, agent, name);
  const loggingConfigs = runtimeLogging(scope, settings, agent);
  const networkConfiguration =
    agentcore.RuntimeNetworkConfiguration.usingPublicNetwork();

  const agentRuntimeArtifact = agentcore.AgentRuntimeArtifact.fromEcrRepository(
    props.repository,
    props.imageTag
  );

  const runtime = new agentcore.Runtime(scope, id, {
    runtimeName: name,
    description: props.description,
    agentRuntimeArtifact,
    executionRole,
    networkConfiguration,
    protocolConfiguration: agentcore.ProtocolType.HTTP,
    environmentVariables: props.environment,
    lifecycleConfiguration: LIFECYCLE,
    tracingEnabled: true,
    loggingConfigs,
    manageDeliveryResourcePolicy: false,
  });

  keepRuntimeLogs(scope, agent, runtime);
  keepAgentToItself(runtime, name);

  return runtime;
}
