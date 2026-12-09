import { execFileSync } from "node:child_process";

import { REPOSITORY_DIR } from "./settings/paths.js";

function git(...args: string[]): string {
  const output = execFileSync("git", args, {
    cwd: REPOSITORY_DIR,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });

  return output.trim();
}

export function headCommit(): string | undefined {
  try {
    return git("rev-parse", "HEAD");
  } catch {
    return undefined;
  }
}

function hasChanges(): boolean {
  try {
    const changes = git("status", "--porcelain");

    return changes !== "";
  } catch {
    return false;
  }
}

export function sourceCommit(): string {
  const commit = headCommit();

  if (!commit) {
    return "unknown";
  }

  if (hasChanges()) {
    return `${commit}-uncommitted`;
  }

  return commit;
}
