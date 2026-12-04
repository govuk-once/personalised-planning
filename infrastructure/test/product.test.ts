import assert from "node:assert/strict";
import { test } from "node:test";

import { settingsFrom } from "#backend/config.js";
import { TTL_ATTRIBUTE } from "#backend/table.js";

import { serverToolList } from "../lib/service-graph/tool-schemas.js";
import { mapValues } from "../lib/shared/records.js";
import { serverTools } from "../scripts/src/server-tools.ts";
import { type Resource, resourcesOf, synthClone, theOne } from "./synth.js";

const clone = synthClone("clone-primary");
const functions = resourcesOf(clone, "AWS::Lambda::Function");

function asText(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }

  return "<token>";
}

function environmentOf(name: string): Record<string, string> {
  function isNamed(fn: Resource): boolean {
    return fn.Properties?.FunctionName === name;
  }

  const fn = functions.find(isNamed);
  const environment = fn?.Properties?.Environment as {
    Variables: Record<string, unknown>;
  };

  return mapValues(environment.Variables, asText);
}

test("the Api and Worker get every setting the backend reads", () => {
  const worker = environmentOf("pp-clone-primary-worker");
  const api = environmentOf("pp-clone-primary-api");
  const fromWorker = settingsFrom(worker);
  const fromApi = settingsFrom(api);
  const table = theOne(clone, "AWS::DynamoDB::Table");

  assert.equal(fromWorker.localAgents, false);
  assert.equal(fromWorker.planner.runtimeArn, "<token>");
  assert.equal(fromWorker.chat.runtimeArn, "<token>");
  assert.equal(fromWorker.jobsTable, "<token>");
  assert.equal(fromApi.jobsTable, "<token>");
  assert.equal(fromApi.workerFunction, "<token>");
  assert.deepEqual(table.Properties?.TimeToLiveSpecification, {
    AttributeName: TTL_ATTRIBUTE,
    Enabled: true,
  });
});

test("the gateway offers the tools the service graph's MCP server lists", async () => {
  const listed = await serverTools();
  const saved = serverToolList();
  const behind = "The MCP server's tools changed: run npm run tool-schemas";

  assert.deepEqual(saved, listed, behind);
});
