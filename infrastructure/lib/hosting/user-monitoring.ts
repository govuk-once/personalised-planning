import { Fn } from "aws-cdk-lib";
import * as rum from "aws-cdk-lib/aws-rum";
import type * as s3 from "aws-cdk-lib/aws-s3";
import type { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import { rumLogGroupPrefix } from "../settings/log-group-names.js";
import { browserMonitoringName } from "../settings/resource-names.js";
import { keepServiceLogGroup } from "../shared/service-log-group.js";
import { anyoneMaySend, monitorArn } from "./monitor-access.js";
import { sourceMapsBucket } from "./source-maps.js";

export type UserMonitoring = {
  monitor: rum.CfnAppMonitor;
  logGroupName: string;
  sourceMaps: s3.Bucket;
};

function logGroupOf(name: string, monitor: rum.CfnAppMonitor): string {
  const idParts = Fn.split("-", monitor.attrId);
  const idStart = Fn.select(0, idParts);
  const start = rumLogGroupPrefix(name);

  return Fn.join("", [start, idStart]);
}

export function userMonitoring(
  scope: Construct,
  settings: CloneSettings,
  domain: string,
): UserMonitoring {
  const name = browserMonitoringName(settings.prefix);
  const arn = monitorArn(scope, name);
  const policyDocument = anyoneMaySend(scope, arn);
  const sourceMaps = sourceMapsBucket(scope, settings, arn);

  const monitor = new rum.CfnAppMonitor(scope, "UserMonitoring", {
    name,
    domainList: [domain],
    platform: "Web",
    cwLogEnabled: true,
    customEvents: {
      status: "ENABLED",
    },
    appMonitorConfiguration: {
      allowCookies: true,
      enableXRay: true,
      sessionSampleRate: 1,
      telemetries: ["errors", "performance", "http"],
    },
    resourcePolicy: {
      policyDocument,
    },
    deobfuscationConfiguration: {
      javaScriptSourceMaps: {
        status: "ENABLED",
        s3Uri: `s3://${sourceMaps.bucketName}`,
      },
    },
  });

  const logGroupName = logGroupOf(name, monitor);

  keepServiceLogGroup(scope, "UserMonitoringLogs", logGroupName);

  if (sourceMaps.policy) {
    monitor.node.addDependency(sourceMaps.policy);
  }

  return {
    monitor,
    logGroupName,
    sourceMaps,
  };
}
