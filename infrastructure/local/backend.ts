import type * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import type * as lambda from "aws-cdk-lib/aws-lambda";

import type { JobsStack } from "#lib/jobs/jobs-stack.js";

import { backendEnvironment } from "./environment.js";

export type LocalBackend = {
  api: string;
  worker: string;
  lambdaIds: string[];
};

function resourceOf(fn: lambda.IFunction): lambda.CfnFunction {
  return fn.node.defaultChild as lambda.CfnFunction;
}

export function localBackend(jobs: JobsStack): LocalBackend {
  const apiResource = resourceOf(jobs.api);
  const workerResource = resourceOf(jobs.worker);
  const api = apiResource.functionName as string;
  const worker = workerResource.functionName as string;
  const table = jobs.table.node.defaultChild as dynamodb.CfnTable;
  const tableName = table.tableName as string;
  const environment = backendEnvironment(tableName, worker);

  function logicalIdOf(resource: lambda.CfnFunction): string {
    return jobs.getLogicalId(resource);
  }

  const lambdas = [apiResource, workerResource];
  const lambdaIds = lambdas.map(logicalIdOf);

  for (const [name, value] of Object.entries(environment)) {
    jobs.api.addEnvironment(name, value);
    jobs.worker.addEnvironment(name, value);
  }

  return {
    api,
    worker,
    lambdaIds,
  };
}
