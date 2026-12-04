import type { Resource } from "./synth.js";

type Property = [string, unknown];

function logGroupOf(fn: Resource): unknown {
  const config = fn.Properties?.LoggingConfig as { LogGroup?: unknown };

  return config?.LogGroup;
}

export function isUnlogged(fn: Resource): boolean {
  return !logGroupOf(fn);
}

export function groupNameOf(group: Resource): string {
  return String(group.Properties?.LogGroupName);
}

export function hasColon(name: string): boolean {
  return name.includes(":");
}

export function startsJob(call: Resource): boolean {
  const json = JSON.stringify(call);

  return json.includes("startJob");
}

function isNameProperty([key]: Property): boolean {
  return key.endsWith("Name") && key !== "MetricName";
}

function valueOf([, value]: Property): unknown {
  return value;
}

function isText(value: unknown): value is string {
  return typeof value === "string";
}

export function physicalNames(resource: Resource): string[] {
  if (resource.Type === "AWS::IAM::Policy") {
    return [];
  }

  const properties = Object.entries(resource.Properties ?? {});
  const named = properties.filter(isNameProperty);
  const values = named.map(valueOf);

  return values.filter(isText);
}
