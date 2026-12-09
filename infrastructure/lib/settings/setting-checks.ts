import type { DEFAULTS } from "./defaults.js";
import { type Rule, RULES } from "./setting-rules.js";

type Settings = typeof DEFAULTS;

const NO_ORIGIN =
  "This checkout has no GitHub origin, so name the repository: " +
  "-c repository=https://github.com/<owner>/<name>, or in clones/<name>.json";

type Entry = [string, string];

function isEmpty([, value]: Entry): boolean {
  return value === "";
}

function keyOf([key]: Entry): string {
  return key;
}

function emptyNames(settings: Settings): string[] {
  const entries = Object.entries(settings);
  const empty = entries.filter(isEmpty);

  return empty.map(keyOf);
}

function brokenRule(settings: Settings): Rule | undefined {
  function isBroken(rule: Rule): boolean {
    const value = settings[rule.key];

    return !rule.isValid(value);
  }

  return RULES.find(isBroken);
}

export function checkSettings(settings: Settings): void {
  const empty = emptyNames(settings);
  const broken = brokenRule(settings);

  if (settings.repository === "") {
    throw new Error(NO_ORIGIN);
  }

  if (empty.length > 0) {
    const names = empty.join(", ");
    const problem = `Empty: ${names}. Give each a value, or leave it out`;

    throw new Error(problem);
  }

  if (broken) {
    const value = settings[broken.key];
    const problem = `${broken.key} must be ${broken.shape}, not "${value}"`;

    throw new Error(problem);
  }
}
