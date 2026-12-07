import { ArnFormat, Stack } from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import * as xray from "aws-cdk-lib/aws-xray";
import type { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import {
  AGENTS,
  type AgentName,
  PREVIEWS_SITE,
  prefixOf,
  runtimeName,
} from "../settings/names.js";
import { gatewayName, traceDeliveryName } from "../settings/resource-names.js";
import { agentCoreArn } from "./agentcore-principal.js";

function sources(scope: Construct, prefix: string): string[] {
  const gateway = gatewayName(prefix);
  const gatewayArn = agentCoreArn(scope, "gateway", gateway);

  function runtimeArnOf(agent: AgentName): string {
    const runtime = runtimeName(prefix, agent);

    return agentCoreArn(scope, "runtime", runtime);
  }

  const runtimeArns = AGENTS.map(runtimeArnOf);

  return [...runtimeArns, gatewayArn];
}

function allowDelivery(scope: Construct, prefix: string): iam.PolicyStatement {
  const stack = Stack.of(scope);
  const logGeneratingResources = sources(scope, prefix);
  const principal = new iam.ServicePrincipal("delivery.logs.amazonaws.com");

  const deliverySources = stack.formatArn({
    service: "logs",
    resource: "delivery-source",
    resourceName: "*",
    arnFormat: ArnFormat.COLON_RESOURCE_NAME,
  });

  return new iam.PolicyStatement({
    sid: "AgentCoreTraceDelivery",
    principals: [principal],
    actions: ["xray:PutTraceSegments"],
    resources: ["*"],
    conditions: {
      StringEquals: {
        "aws:SourceAccount": stack.account,
      },
      ArnLike: {
        "aws:SourceArn": deliverySources,
      },
      "ForAllValues:ArnLike": {
        "logs:LogGeneratingResourceArns": logGeneratingResources,
      },
    },
  });
}

function tracedPrefix(settings: CloneSettings): string {
  if (settings.name === PREVIEWS_SITE) {
    return prefixOf("*");
  }

  return settings.prefix;
}

export function traceDeliveryPolicy(
  scope: Construct,
  settings: CloneSettings,
): xray.CfnResourcePolicy {
  const stack = Stack.of(scope);
  const traced = tracedPrefix(settings);
  const statement = allowDelivery(scope, traced);
  const policyName = traceDeliveryName(settings.prefix);

  const document = new iam.PolicyDocument({
    statements: [statement],
  });

  const policyDocument = stack.toJsonString(document);

  return new xray.CfnResourcePolicy(scope, "TraceDeliveryPolicy", {
    policyName,
    policyDocument,
  });
}
