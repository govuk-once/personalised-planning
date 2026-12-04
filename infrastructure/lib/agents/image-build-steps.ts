import { join } from "node:path";

import { Duration } from "aws-cdk-lib";
import type * as codebuild from "aws-cdk-lib/aws-codebuild";
import * as iam from "aws-cdk-lib/aws-iam";
import { NodejsFunction } from "aws-cdk-lib/aws-lambda-nodejs";
import type { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import { lambdaLogGroupName } from "../settings/log-group-names.js";
import { type ImageStep, imageStepName } from "../settings/resource-names.js";
import { INFRASTRUCTURE_DIR } from "../settings/paths.js";
import { lambdaRole } from "../shared/lambda-role.js";
import { ARCHITECTURE, NODE_RUNTIME } from "../shared/lambda-platform.js";
import { oneYearLogGroup } from "../shared/one-year-log-group.js";

type Step = {
  id: string;
  name: ImageStep;
  description: string;
  actions: string[];
};

type Target = {
  settings: CloneSettings;
  project: codebuild.Project;
};

function step(scope: Construct, target: Target, props: Step): NodejsFunction {
  const { settings, project } = target;
  const file = `${props.name}.ts`;
  const logsId = `${props.id}Logs`;
  const entry = join(INFRASTRUCTURE_DIR, "handlers", file);
  const depsLockFilePath = join(INFRASTRUCTURE_DIR, "package-lock.json");
  const functionName = imageStepName(settings.prefix, props.name);
  const logGroupName = lambdaLogGroupName(functionName);
  const logGroup = oneYearLogGroup(scope, logsId, logGroupName);
  const role = lambdaRole(scope, props.id, functionName, logGroup);

  const fn = new NodejsFunction(scope, props.id, {
    functionName,
    description: props.description,
    entry,
    projectRoot: INFRASTRUCTURE_DIR,
    depsLockFilePath,
    runtime: NODE_RUNTIME,
    architecture: ARCHITECTURE,
    timeout: Duration.seconds(30),
    role,
    logGroup,
  });

  const permission = new iam.PolicyStatement({
    actions: props.actions,
    resources: [project.projectArn],
  });

  fn.addToRolePolicy(permission);

  return fn;
}

export function imageBuildSteps(
  scope: Construct,
  settings: CloneSettings,
  project: codebuild.Project,
) {
  const target = {
    settings,
    project,
  };

  const start = step(scope, target, {
    id: "StartImageBuild",
    name: "start-image-build",
    description: "Starts the agents' image build",
    actions: [
      "codebuild:StartBuild",
      "codebuild:ListBuildsForProject",
      "codebuild:BatchDeleteBuilds",
    ],
  });

  const check = step(scope, target, {
    id: "CheckImageBuild",
    name: "check-image-build",
    description: "Checks the agents' image build",
    actions: ["codebuild:BatchGetBuilds"],
  });

  return {
    start,
    check,
  };
}
