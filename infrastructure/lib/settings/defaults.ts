import { originRepository } from "./origin-repository.js";

export const DEFAULTS = {
  repository: originRepository(),
  branch: "main",
  siteUser: "pp",
  agentModel: "eu.anthropic.claude-sonnet-5",
  conversationTurns: "15",
  alarmRequests: "50",
  quickReplies: "on",
};

export type SettingKey = keyof typeof DEFAULTS;

export const ADDRESS = "address";

export const PREVIEW = "preview";

export function settingNames(): string[] {
  const keys = Object.keys(DEFAULTS);

  return [ADDRESS, PREVIEW, ...keys];
}
