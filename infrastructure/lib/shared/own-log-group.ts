import {
  Annotations,
  type CfnResource,
  CustomResourceProviderBase,
} from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import type * as logs from "aws-cdk-lib/aws-logs";
import type { IConstruct } from "constructs";

import { logGroupAndStreams } from "./log-group-arn.js";

export function ownLogGroupOnly(
  scope: IConstruct,
  logGroupName: string,
): iam.PolicyStatement[] {
  const own = logGroupAndStreams(scope, logGroupName);

  const noRecreating = new iam.PolicyStatement({
    effect: iam.Effect.DENY,
    actions: ["logs:CreateLogGroup"],
    resources: own,
  });

  const noOtherGroups = new iam.PolicyStatement({
    effect: iam.Effect.DENY,
    actions: ["logs:CreateLogStream", "logs:PutLogEvents"],
    notResources: own,
  });

  return [noRecreating, noOtherGroups];
}

function roleOf(owner: IConstruct): IConstruct | undefined {
  if (owner instanceof lambda.Function) {
    return owner.role;
  }

  if (owner instanceof CustomResourceProviderBase) {
    return owner.node.tryFindChild("Role");
  }

  return undefined;
}

function addToRole(owner: IConstruct, statement: iam.PolicyStatement): void {
  if (owner instanceof lambda.Function) {
    owner.addToRolePolicy(statement);
  }

  if (owner instanceof CustomResourceProviderBase) {
    const json = statement.toStatementJson();

    owner.addToRolePolicy(json);
  }
}

function cantKeep(node: CfnResource): void {
  const problem = `Can't keep ${node.node.path} to its own log group`;

  Annotations.of(node).addError(problem);
}

export function keepToOwnLogGroup(
  node: CfnResource,
  logGroup: logs.LogGroup,
  logGroupName: string,
): void {
  const owner = node.node.scope;

  if (!owner) {
    cantKeep(node);

    return;
  }

  const role = roleOf(owner);

  if (!role) {
    cantKeep(node);

    return;
  }

  const statements = ownLogGroupOnly(node, logGroupName);

  for (const statement of statements) {
    addToRole(owner, statement);
  }

  role.node.addDependency(logGroup);
}
