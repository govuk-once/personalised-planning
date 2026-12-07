import { CfnOutput, Fn } from "aws-cdk-lib";
import type { Construct } from "constructs";

import type { Website } from "../hosting/hosting-stack.js";
import type { CloneSettings } from "../settings/clone-settings.js";
import { constructId, PREVIEWS_SITE, prefixOf } from "../settings/names.js";

const SHARED = [
  "appId",
  "computeRoleArn",
  "apiName",
  "monitorId",
  "sourceMapsBucket",
  "rumLogGroupName",
] as const;

type Part = (typeof SHARED)[number];

export type SharedSite = Record<Part, string>;

type Sharing = {
  website: Website;
  apiName: string;
};

function exportName(part: Part): string {
  const prefix = prefixOf(PREVIEWS_SITE);

  return `${prefix}-${part}`;
}

export function shareWithPreviews(
  scope: Construct,
  settings: CloneSettings,
  sharing: Sharing,
): void {
  if (settings.name !== PREVIEWS_SITE) {
    return;
  }

  const { website, apiName } = sharing;

  const site: SharedSite = {
    appId: website.appId,
    computeRoleArn: website.computeRoleArn,
    apiName,
    monitorId: website.rumAppMonitorId,
    sourceMapsBucket: website.sourceMapsBucket,
    rumLogGroupName: website.rumLogGroupName,
  };

  function share(part: Part): void {
    const id = constructId("shared", part);

    new CfnOutput(scope, id, {
      value: site[part],
      exportName: exportName(part),
    });
  }

  SHARED.forEach(share);
}

function imported(part: Part): [Part, string] {
  const name = exportName(part);
  const value = Fn.importValue(name);

  return [part, value];
}

export function sharedSite(): SharedSite {
  const entries = SHARED.map(imported);

  return Object.fromEntries(entries) as SharedSite;
}
