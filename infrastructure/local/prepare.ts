import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { App } from "aws-cdk-lib";
import type * as lambda from "aws-cdk-lib/aws-lambda";

import { createClone } from "#lib/clone.js";
import { backendVariables } from "#lib/hosting/amplify-branch.js";
import { cdkJsonContext } from "#lib/settings/cdk-context.js";
import { cloneSettings } from "#lib/settings/clone-settings.js";

import { agentEnvironments, websiteEnvironment } from "./environment.js";
import { localBackend } from "./backend.js";
import { LOCAL_OUT, writeEnvFile, writeLocalRun } from "./run-files.js";

const NO_ACCOUNT = "000000000000";
const NO_REPOSITORY = "https://github.com/none/none";

const flags = cdkJsonContext();
const app = new App({
  outdir: LOCAL_OUT,
  context: {
    ...flags,
    "aws:cdk:enable-asset-metadata": true,
  },
});

const local: Record<string, string | undefined> = {
  name: "local",
  repository: NO_REPOSITORY,
  quickReplies: process.env.QUICK_REPLIES,
};

function read(key: string): string | undefined {
  return local[key];
}

const settings = cloneSettings(read, NO_ACCOUNT);
const clone = createClone(app, settings);
const { jobs, serviceGraph } = clone.application;
const backend = localBackend(jobs);

app.synth();

const mcp = serviceGraph.mcp.node.defaultChild as lambda.CfnFunction;
const bundle = mcp.getMetadata("aws:asset:path") as string;
const agents = agentEnvironments(settings);
const variables = backendVariables(jobs.api.functionName);
const website = websiteEnvironment(variables, backend.api);

writeEnvFile("planner", agents.planner);
writeEnvFile("conversation", agents.conversation);
writeEnvFile("website", website);

const commonJs = JSON.stringify({
  type: "commonjs",
});
const marker = join(LOCAL_OUT, "package.json");

writeFileSync(marker, commonJs);

const template = join(LOCAL_OUT, jobs.templateFile);
const serviceGraphBundle = join(LOCAL_OUT, bundle);

writeLocalRun({
  template,
  ...backend,
  serviceGraph: serviceGraphBundle,
});

const done = `Prepared the local run in ${LOCAL_OUT}`;

console.log(done);
