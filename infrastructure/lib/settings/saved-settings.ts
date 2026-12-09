import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { ReadSetting } from "./clone-settings.js";
import { settingNames } from "./defaults.js";
import { INFRASTRUCTURE_DIR } from "./paths.js";
import { isCloneName } from "./setting-shapes.js";

const CLONES_DIR = join(INFRASTRUCTURE_DIR, "clones");

type Saved = Record<string, string>;

function refuse(file: string, problem: string): never {
  const message = `${file}: ${problem}`;

  throw new Error(message);
}

function asText(file: string, key: string, value: unknown): string {
  const known = settingNames();

  if (!known.includes(key)) {
    const names = known.join(", ");
    const problem = `"${key}" isn't a setting (${names})`;

    refuse(file, problem);
  }

  if (typeof value === "number") {
    return String(value);
  }

  if (typeof value !== "string") {
    const problem = `"${key}" must be text or a number`;

    refuse(file, problem);
  }

  return value;
}

function jsonIn(file: string): unknown {
  const text = readFileSync(file, "utf8");

  try {
    return JSON.parse(text);
  } catch {
    refuse(file, "it isn't valid JSON");
  }
}

function settingsIn(file: string): Saved {
  const json = jsonIn(file);
  const isObject = typeof json === "object" && json !== null;

  if (!isObject || Array.isArray(json)) {
    refuse(file, 'it must hold one object: { "<setting>": <value> }');
  }

  function asTextEntry([key, value]: [string, unknown]): [string, string] {
    const text = asText(file, key, value);

    return [key, text];
  }

  const entries = Object.entries(json);
  const textEntries = entries.map(asTextEntry);

  return Object.fromEntries(textEntries);
}

function savedSettings(name: string): Saved {
  if (!isCloneName(name)) {
    return {};
  }

  const fileName = `${name}.json`;
  const file = join(CLONES_DIR, fileName);

  if (!existsSync(file)) {
    return {};
  }

  return settingsIn(file);
}

export function withSavedSettings(read: ReadSetting): ReadSetting {
  const name = read("name") ?? "";
  const saved = savedSettings(name);

  function readSetting(key: string): string | undefined {
    return read(key) ?? saved[key];
  }

  return readSetting;
}
