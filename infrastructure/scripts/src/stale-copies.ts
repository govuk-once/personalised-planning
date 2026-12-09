import { execFileSync } from "node:child_process";

import { APP_REGION } from "#lib/settings/regions.js";

import {
  LONGEST_DAYS,
  type StackSummary,
  type StaleCopy,
  staleCopies,
} from "./stale-rules.ts";

const DESCRIBE_STACKS = [
  "cloudformation",
  "describe-stacks",
  "--region",
  APP_REGION,
  "--output",
  "json",
];

function stacksInAws(): StackSummary[] {
  const text = execFileSync("aws", DESCRIBE_STACKS, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });

  const reply = JSON.parse(text) as { Stacks: StackSummary[] };

  return reply.Stacks;
}

function report(copy: StaleCopy): string {
  const destroy = `npx cdk destroy --all -c name=${copy.name} --force`;

  return `${copy.name}: ${copy.problem}. Delete it with ${destroy}`;
}

const stacks = stacksInAws();
const now = new Date();
const stale = staleCopies(stacks, now);

if (stale.length === 0) {
  const fine = `No preview has gone ${LONGEST_DAYS} days without a deploy, and no delete failed`;

  console.log(fine);
} else {
  const lines = stale.map(report);
  const text = lines.join("\n");

  console.error(text);
  process.exitCode = 1;
}
