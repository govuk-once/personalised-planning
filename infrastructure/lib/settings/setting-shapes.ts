import { DIGITS, LETTERS, LOWERCASE } from "./characters.js";

const NAME_CHARACTERS = `${LOWERCASE}${DIGITS}-`;
const PLAIN_CHARACTERS = `${LETTERS}${DIGITS}_.-`;
const BRANCH_CHARACTERS = `${PLAIN_CHARACTERS}/`;
const MODEL_CHARACTERS = `${LOWERCASE}${DIGITS}.:-`;
const EU_CLAUDE = "eu.anthropic.";
const CLI_KEYS = ["acknowledged-issue-numbers", "cli-telemetry"];

export const GITHUB = "https://github.com/";

function onlyFrom(text: string, allowed: string): boolean {
  const characters = [...text];

  function isAllowed(character: string): boolean {
    return allowed.includes(character);
  }

  return characters.every(isAllowed);
}

function someOf(text: string, allowed: string): boolean {
  if (text === "") {
    return false;
  }

  return onlyFrom(text, allowed);
}

export function isCloneName(name: string): boolean {
  const rightLength = name.length >= 3 && name.length <= 20;
  const first = name.charAt(0);
  const startsWithLetter = someOf(first, LOWERCASE);
  const plain = onlyFrom(name, NAME_CHARACTERS);
  const hyphensApart = !name.includes("--");
  const endsWell = !name.endsWith("-");

  return rightLength && startsWithLetter && plain && hyphensApart && endsWell;
}

export function isSettingName(key: string): boolean {
  const isFlag = key.startsWith("@");
  const isCdks = key.includes(":") || CLI_KEYS.includes(key);

  return !isFlag && !isCdks;
}

export function repositoryPath(url: string): string {
  return url.slice(GITHUB.length);
}

export function isGitHubRepository(url: string): boolean {
  const onGitHub = url.startsWith(GITHUB);
  const path = repositoryPath(url);
  const parts = path.split("/");
  const [owner = "", name = ""] = parts;
  const plainOwner = someOf(owner, PLAIN_CHARACTERS);
  const plainName = someOf(name, PLAIN_CHARACTERS);

  return onGitHub && parts.length === 2 && plainOwner && plainName;
}

export function isBranchName(branch: string): boolean {
  return someOf(branch, BRANCH_CHARACTERS);
}

export function isWholeNumber(text: string): boolean {
  const digits = someOf(text, DIGITS);
  const leadingZero = text.startsWith("0");

  return digits && !leadingZero;
}

export function isEuClaude(model: string): boolean {
  const profile = model.startsWith(EU_CLAUDE);
  const rest = model.slice(EU_CLAUDE.length);
  const plain = someOf(rest, MODEL_CHARACTERS);

  return profile && plain;
}

export function isOnOrOff(value: string): boolean {
  return value === "on" || value === "off";
}
