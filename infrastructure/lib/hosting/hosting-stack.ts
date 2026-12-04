import { NestedStack, type NestedStackProps } from "aws-cdk-lib";
import type * as lambda from "aws-cdk-lib/aws-lambda";
import type { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import { websiteDomain } from "../settings/names.js";
import { amplifyApp } from "./amplify-app.js";
import { amplifyBranch } from "./amplify-branch.js";
import { computeRole } from "./compute-role.js";
import { customDomain } from "./custom-domain.js";
import { allowFirewallCheck, serviceRole } from "./service-role.js";
import { nestedSiteParameters } from "./site-parameters.js";
import { userMonitoring } from "./user-monitoring.js";
import { visitsAlarm } from "./visits-alarm.js";
import { websiteLogs } from "./website-logs.js";

type HostingProps = NestedStackProps & {
  settings: CloneSettings;
  api: lambda.IFunction;
};

export type Website = {
  appId: string;
  appArn: string;
  branchName: string;
  url: string;
  amplifyUrl: string;
  logGroupName: string;
  rumAppMonitor: string;
  rumLogGroupName: string;
  sourceMapsBucket: string;
  visitsAlarm: string;
};

export class HostingStack extends NestedStack {
  readonly website: Website;

  constructor(scope: Construct, id: string, props: HostingProps) {
    const { settings, api } = props;

    super(scope, id, {
      description: `${settings.name}: website`,
    });

    const service = serviceRole(this, settings);
    const compute = computeRole(this, settings, api);
    const { githubToken, sitePassword, alarmEmail } =
      nestedSiteParameters(this);

    const app = amplifyApp(this, settings, service, {
      githubToken: githubToken.valueAsString,
      sitePassword: sitePassword.valueAsString,
    });
    const domainName = websiteDomain(settings.address);
    const monitoring = userMonitoring(this, settings, domainName);
    const { monitor, sourceMaps } = monitoring;
    const branch = amplifyBranch(this, settings, app, compute, api, monitoring);
    const domain = customDomain(this, domainName, app, branch);
    const url = `https://${domain.domainName}`;
    const amplifyUrl = `https://${branch.attrBranchName}.${app.attrDefaultDomain}`;
    const logs = websiteLogs(this, app, service);
    const alarm = visitsAlarm(this, settings, app, {
      url,
      email: alarmEmail.valueAsString,
    });

    allowFirewallCheck(service, app);
    sourceMaps.grantPut(service);

    this.website = {
      appId: app.attrAppId,
      appArn: app.attrArn,
      branchName: branch.attrBranchName,
      url,
      amplifyUrl,
      logGroupName: logs.logGroupName,
      rumAppMonitor: monitor.name,
      rumLogGroupName: monitoring.logGroupName,
      sourceMapsBucket: sourceMaps.bucketName,
      visitsAlarm: alarm.alarmName,
    };
  }
}
