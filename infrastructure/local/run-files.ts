import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { INFRASTRUCTURE_DIR } from "#lib/settings/paths.js";

export const LOCAL_OUT = join(INFRASTRUCTURE_DIR, "cdk.out.local");

export const RUN_FILE = join(LOCAL_OUT, "local.json");

type Resource = {
  Type: string;
  Properties: Record<string, unknown>;
};

export type LocalRun = {
  template: string;
  api: string;
  worker: string;
  lambdaIds: string[];
  serviceGraph: string;
};

function isTable(resource: Resource): boolean {
  return resource.Type === "AWS::DynamoDB::Table";
}

function tableDefinition(template: string) {
  const text = readFileSync(template, "utf8");
  const json = JSON.parse(text) as {
    Resources: Record<string, Resource>;
  };
  const resources = Object.values(json.Resources);
  const table = resources.find(isTable);

  if (!table) {
    const problem = `${template} has no DynamoDB table`;

    throw new Error(problem);
  }

  const properties = table.Properties;

  return {
    TableName: properties.TableName,
    KeySchema: properties.KeySchema,
    AttributeDefinitions: properties.AttributeDefinitions,
    BillingMode: properties.BillingMode,
  };
}

function asLine([name, value]: [string, string]): string {
  return `${name}=${value}\n`;
}

function asEnvFile(environment: Record<string, string>): string {
  const entries = Object.entries(environment);
  const lines = entries.map(asLine);

  return lines.join("");
}

export function writeEnvFile(
  name: string,
  environment: Record<string, string>,
): void {
  const fileName = `${name}.env`;
  const path = join(LOCAL_OUT, fileName);
  const text = asEnvFile(environment);

  writeFileSync(path, text);
}

export function writeLocalRun(run: LocalRun): void {
  const table = tableDefinition(run.template);
  const summary = {
    ...run,
    table,
  };
  const json = JSON.stringify(summary, null, 2);
  const text = `${json}\n`;

  writeFileSync(RUN_FILE, text);
}
