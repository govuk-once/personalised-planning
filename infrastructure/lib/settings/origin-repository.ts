import { execFileSync } from "node:child_process";

import { REPOSITORY_DIR } from "./paths.js";
import { GITHUB } from "./setting-shapes.js";

const SSH = "git@github.com:";
const GIT_SUFFIX = ".git";

function originUrl(): string {
  try {
    const output = execFileSync("git", ["remote", "get-url", "origin"], {
      cwd: REPOSITORY_DIR,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });

    return output.trim();
  } catch {
    return "";
  }
}

function withoutGitSuffix(url: string): string {
  if (!url.endsWith(GIT_SUFFIX)) {
    return url;
  }

  const end = url.length - GIT_SUFFIX.length;

  return url.slice(0, end);
}

export function originRepository(): string {
  const url = originUrl();
  const plain = withoutGitSuffix(url);

  if (!plain.startsWith(SSH)) {
    return plain;
  }

  const path = plain.slice(SSH.length);

  return `${GITHUB}${path}`;
}
