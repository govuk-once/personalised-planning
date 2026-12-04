import { readFileSync } from "node:fs";
import { join } from "node:path";

import * as s3assets from "aws-cdk-lib/aws-s3-assets";
import type { Construct } from "constructs";

import { AGENT_DIR, IMAGE_BUILD_DIR } from "../settings/paths.js";

function trimmed(line: string): string {
  return line.trim();
}

function isPattern(line: string): boolean {
  const isComment = line.startsWith("#");

  return line !== "" && !isComment;
}

function ignoredByDocker(): string[] {
  const path = join(AGENT_DIR, ".dockerignore");
  const text = readFileSync(path, "utf8");
  const lines = text.split("\n");
  const cleaned = lines.map(trimmed);

  return cleaned.filter(isPattern);
}

export function agentSource(scope: Construct): s3assets.Asset {
  const exclude = ignoredByDocker();

  return new s3assets.Asset(scope, "AgentSource", {
    path: AGENT_DIR,
    exclude,
  });
}

export function imageBuildScripts(scope: Construct): s3assets.Asset {
  return new s3assets.Asset(scope, "ImageBuildScripts", {
    path: IMAGE_BUILD_DIR,
  });
}
