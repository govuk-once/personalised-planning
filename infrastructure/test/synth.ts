import { App, Stack } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";

import { createClone } from "../lib/clone.js";
import { cdkJsonContext } from "../lib/settings/cdk-context.js";
import { cloneSettings } from "../lib/settings/clone-settings.js";

export type Resource = {
  Type: string;
  Properties?: Record<string, unknown>;
  DeletionPolicy?: string;
  DependsOn?: string[];
};

type Json = {
  Resources?: Record<string, Resource>;
};

export const TEST_ACCOUNT = "123456789012";

export const TEST_REPOSITORY = "https://github.com/example/repository";

export function synthClone(name: string): Json[] {
  const flags = cdkJsonContext();
  const context = {
    ...flags,
    "aws:cdk:bundling-stacks": [],
  };
  const app = new App({
    context,
  });

  function read(key: string): string | undefined {
    if (key === "name") {
      return name;
    }

    if (key === "repository") {
      return TEST_REPOSITORY;
    }

    return undefined;
  }

  const settings = cloneSettings(read, TEST_ACCOUNT);

  createClone(app, settings);

  const constructs = app.node.findAll();
  const stacks = constructs.filter(Stack.isStack);

  return stacks.map(templateOf);
}

function templateOf(stack: Stack): Json {
  const template = Template.fromStack(stack);

  return template.toJSON();
}

function resourcesIn(template: Json): Resource[] {
  const resources = template.Resources ?? {};

  return Object.values(resources);
}

export function resourcesOf(templates: Json[], type?: string): Resource[] {
  const all = templates.flatMap(resourcesIn);

  function isWanted(resource: Resource): boolean {
    return !type || resource.Type === type;
  }

  return all.filter(isWanted);
}

export function theOne(templates: Json[], type: string): Resource {
  const [only, ...others] = resourcesOf(templates, type);

  if (!only || others.length > 0) {
    const problem = `The clone should have exactly one ${type}`;

    throw new Error(problem);
  }

  return only;
}
