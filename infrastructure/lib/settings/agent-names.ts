import type { AgentName } from "./names.js";
import { secretsPrefix } from "./resource-names.js";

export function imageRepositoryName(prefix: string, agent: AgentName): string {
  return `${prefix}/${agent}`;
}

export function agentSettingsName(prefix: string, suffix: string): string {
  const folder = secretsPrefix(prefix);

  return `${folder}agent-settings-${suffix}`;
}
