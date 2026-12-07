export const CLONE_TAG = "pp:clone";

export const DEFAULT_ENDPOINT = "DEFAULT";

export const AGENTS = ["planner", "conversation"] as const;

export type AgentName = (typeof AGENTS)[number];

export const WEBSITE_ZONE = "development.pp.once.service.gov.uk";

export const MAIN_SITE = "main";

export const PREVIEWS_SITE = "previews";

export function websiteDomain(cloneName: string): string {
  return `${cloneName}.${WEBSITE_ZONE}`;
}

export function anyWebsiteDomain(): string {
  return `*.${WEBSITE_ZONE}`;
}

export function prefixOf(cloneName: string): string {
  return `pp-${cloneName}`;
}

export function dashed(prefix: string, part: string): string {
  return `${prefix}-${part}`;
}

export function runtimePrefix(prefix: string): string {
  return prefix.replaceAll("-", "_");
}

export function runtimeName(prefix: string, agent: AgentName): string {
  const underscored = runtimePrefix(prefix);

  return `${underscored}_${agent}`;
}

export function idsOf(agentCoreName: string): string {
  return `${agentCoreName}-*`;
}

function capitalised(part: string): string {
  const first = part.charAt(0);

  return first.toUpperCase() + part.slice(1);
}

export function constructId(...parts: string[]): string {
  const capitalisedParts = parts.map(capitalised);

  return capitalisedParts.join("");
}
