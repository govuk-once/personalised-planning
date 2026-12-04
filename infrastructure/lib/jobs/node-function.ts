import type { Duration } from "aws-cdk-lib";
import * as lambda from "aws-cdk-lib/aws-lambda";
import { NodejsFunction, OutputFormat } from "aws-cdk-lib/aws-lambda-nodejs";
import type { Construct } from "constructs";

import { lambdaLogGroupName } from "../settings/log-group-names.js";
import { BACKEND_DIR } from "../settings/paths.js";
import { lambdaRole } from "../shared/lambda-role.js";
import {
  ARCHITECTURE,
  ESBUILD_TARGET,
  NODE_RUNTIME,
} from "../shared/lambda-platform.js";
import { oneYearLogGroup } from "../shared/one-year-log-group.js";

const REQUIRE_SHIM =
  "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);";

export type NodeFunctionProps = {
  functionName: string;
  description: string;
  entry: string;
  timeout: Duration;
  environment: Record<string, string>;
  reservedConcurrentExecutions?: number;
};

const BUNDLING = {
  format: OutputFormat.ESM,
  target: ESBUILD_TARGET,
  bundleAwsSDK: true,
  minify: false,
  sourceMap: false,
  banner: REQUIRE_SHIM,
};

export function nodeFunction(
  scope: Construct,
  id: string,
  props: NodeFunctionProps,
): NodejsFunction {
  const logGroupName = lambdaLogGroupName(props.functionName);
  const logsId = `${id}Logs`;
  const logGroup = oneYearLogGroup(scope, logsId, logGroupName);
  const role = lambdaRole(scope, id, props.functionName, logGroup);

  return new NodejsFunction(scope, id, {
    functionName: props.functionName,
    description: props.description,
    entry: `${BACKEND_DIR}/src/${props.entry}`,
    handler: "handler",
    projectRoot: BACKEND_DIR,
    depsLockFilePath: `${BACKEND_DIR}/package-lock.json`,
    runtime: NODE_RUNTIME,
    architecture: ARCHITECTURE,
    tracing: lambda.Tracing.ACTIVE,
    timeout: props.timeout,
    memorySize: 512,
    role,
    logGroup,
    environment: props.environment,
    reservedConcurrentExecutions: props.reservedConcurrentExecutions,
    bundling: BUNDLING,
  });
}
