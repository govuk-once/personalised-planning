import {
  conversationEnvironment,
  plannerEnvironment,
} from "#lib/agents/agent-environment.js";
import { agentSettingsValues } from "#lib/agents/agent-settings.js";
import type { CloneSettings } from "#lib/settings/clone-settings.js";
import { APP_REGION } from "#lib/settings/regions.js";

import { MCP_PATH, PORTS } from "./ports.js";

function fromDocker(port: number): string {
  return `http://host.docker.internal:${port}`;
}

export function backendEnvironment(table: string, worker: string) {
  const planner = fromDocker(PORTS.planner);
  const conversation = fromDocker(PORTS.conversation);

  return {
    JOBS_TABLE: table,
    WORKER_FUNCTION_NAME: worker,
    LOCAL_MODE: "true",
    AGENT_URL: `${planner}/invocations`,
    CHAT_AGENT_URL: `${conversation}/invocations`,
    AWS_ENDPOINT_URL_DYNAMODB: fromDocker(PORTS.dynamodb),
    AWS_ENDPOINT_URL_LAMBDA: fromDocker(PORTS.worker),
  };
}

function localAgent(
  environment: Record<string, string>,
): Record<string, string> {
  const gateway = fromDocker(PORTS.gateway);
  const mcp = `${gateway}${MCP_PATH}`;
  const settings = agentSettingsValues(mcp);

  return {
    ...environment,
    ...settings,
    AWS_REGION: APP_REGION,
    OTEL_SDK_DISABLED: "true",
  };
}

export function agentEnvironments(settings: CloneSettings) {
  const planner = plannerEnvironment(settings, "");
  const conversation = conversationEnvironment(settings, "");

  return {
    planner: localAgent(planner),
    conversation: localAgent(conversation),
  };
}

type Variable = {
  name: string;
  value: string;
};

function asEntry(variable: Variable): [string, string] {
  return [variable.name, variable.value];
}

export function websiteEnvironment(
  variables: Variable[],
  api: string,
): Record<string, string> {
  const entries = variables.map(asEntry);
  const fromBranch = Object.fromEntries(entries);

  return {
    ...fromBranch,
    BACKEND_FUNCTION_NAME: api,
    BACKEND_LAMBDA_ENDPOINT: `http://127.0.0.1:${PORTS.api}`,
  };
}
