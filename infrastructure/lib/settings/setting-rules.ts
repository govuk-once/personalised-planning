import type { SettingKey } from "./defaults.js";
import {
  isBranchName,
  isEuClaude,
  isGitHubRepository,
  isOnOrOff,
  isWholeNumber,
} from "./setting-shapes.js";

export type Rule = {
  key: SettingKey;
  isValid: (value: string) => boolean;
  shape: string;
};

export const RULES: Rule[] = [
  {
    key: "repository",
    isValid: isGitHubRepository,
    shape: "a GitHub repository, https://github.com/<owner>/<name>",
  },
  {
    key: "branch",
    isValid: isBranchName,
    shape: "a branch name of letters, digits, . _ - or /",
  },
  {
    key: "conversationTurns",
    isValid: isWholeNumber,
    shape: "a positive whole number, e.g. 15",
  },
  {
    key: "agentModel",
    isValid: isEuClaude,
    shape:
      "an EU inference profile for Claude, e.g. eu.anthropic.claude-sonnet-5",
  },
  {
    key: "alarmRequests",
    isValid: isWholeNumber,
    shape: "a positive whole number, e.g. 50",
  },
  {
    key: "quickReplies",
    isValid: isOnOrOff,
    shape: "on or off",
  },
];
