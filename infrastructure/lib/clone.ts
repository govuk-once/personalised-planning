import { type App, Tags } from "aws-cdk-lib";

import { ApplicationStack } from "./application-stack.js";
import { FirewallStack } from "./firewall/firewall-stack.js";
import { PreviewStack } from "./previews/preview-stack.js";
import type { CloneSettings } from "./settings/clone-settings.js";
import { CLONE_TAG } from "./settings/names.js";
import { firewallStackName } from "./settings/resource-names.js";
import { APP_REGION, FIREWALL_REGION } from "./settings/regions.js";
import { keepEveryLogForAYear } from "./shared/log-retention-aspects.js";

export type Clone = {
  application: ApplicationStack;
  firewall: FirewallStack;
};

function tagsOf(settings: CloneSettings): Record<string, string> {
  return {
    [CLONE_TAG]: settings.name,
  };
}

export function createClone(app: App, settings: CloneSettings): Clone {
  const firewallId = firewallStackName(settings.prefix);
  const tags = tagsOf(settings);

  const application = new ApplicationStack(app, settings.prefix, {
    settings,
    description: `${settings.name}: everything, apart from firewall`,
    env: {
      account: settings.account,
      region: APP_REGION,
    },
    tags,
    crossRegionReferences: true,
  });

  const firewall = new FirewallStack(app, firewallId, {
    settings,
    website: application.website,
    description: `${settings.name}: firewall`,
    env: {
      account: settings.account,
      region: FIREWALL_REGION,
    },
    tags,
    crossRegionReferences: true,
  });

  Tags.of(app).add(CLONE_TAG, settings.name);
  keepEveryLogForAYear(app);

  return {
    application,
    firewall,
  };
}

export function createPreview(app: App, settings: CloneSettings): PreviewStack {
  const preview = new PreviewStack(app, settings.prefix, {
    settings,
    description: `${settings.name}: preview of ${settings.branch}, ${settings.preview}`,
    env: {
      account: settings.account,
      region: APP_REGION,
    },
    tags: tagsOf(settings),
  });

  Tags.of(app).add(CLONE_TAG, settings.name);
  keepEveryLogForAYear(app);

  return preview;
}
