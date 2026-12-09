import { Aspects, CfnResource, RemovalPolicy } from "aws-cdk-lib";
import type { App, IAspect } from "aws-cdk-lib";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as logs from "aws-cdk-lib/aws-logs";
import type { IConstruct } from "constructs";

import { helperLogGroupName } from "../settings/log-group-names.js";
import { keepToOwnLogGroup } from "./own-log-group.js";
import { ONE_YEAR, oneYearLogGroup } from "./one-year-log-group.js";

const FUNCTION_TYPE = "AWS::Lambda::Function";

class KeepLogGroupsForAYear implements IAspect {
  visit(node: IConstruct): void {
    if (node instanceof logs.CfnLogGroup) {
      node.retentionInDays = ONE_YEAR;
      node.applyRemovalPolicy(RemovalPolicy.DESTROY);
    }
  }
}

function hasOwnLogGroup(node: CfnResource): boolean {
  if (!(node instanceof lambda.CfnFunction)) {
    return false;
  }

  const config = node.loggingConfig as lambda.CfnFunction.LoggingConfigProperty;

  return Boolean(config?.logGroup);
}

function ownerOf(node: CfnResource): IConstruct {
  return node.node.scope ?? node;
}

class GiveEveryFunctionALogGroup implements IAspect {
  visit(node: IConstruct): void {
    if (!(node instanceof CfnResource)) {
      return;
    }

    if (node.cfnResourceType !== FUNCTION_TYPE || hasOwnLogGroup(node)) {
      return;
    }

    const owner = ownerOf(node);
    const name = helperLogGroupName(owner.node.path);
    const logsId = `${node.node.id}Logs`;
    const logGroup = oneYearLogGroup(owner, logsId, name);

    node.addPropertyOverride("LoggingConfig.LogGroup", logGroup.logGroupName);
    keepToOwnLogGroup(node, logGroup, name);
  }
}

export function keepEveryLogForAYear(app: App): void {
  const aspects = Aspects.of(app);
  const giveLogGroups = new GiveEveryFunctionALogGroup();
  const keepForAYear = new KeepLogGroupsForAYear();

  aspects.add(giveLogGroups);
  aspects.add(keepForAYear);
}
