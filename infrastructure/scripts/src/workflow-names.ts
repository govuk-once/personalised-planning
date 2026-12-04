import { DEFAULTS } from "#lib/settings/defaults.js";
import { checkedName } from "#lib/settings/name-checks.js";
import {
  MAIN_SITE,
  PREVIEWS_SITE,
  prefixOf,
  websiteDomain,
} from "#lib/settings/names.js";
import { HAND_MADE_PREFIX, previewName } from "#lib/settings/preview-name.js";
import { APP_REGION } from "#lib/settings/regions.js";
import { firewallStackName } from "#lib/settings/resource-names.js";

import { shellAssignments } from "./shell-values.ts";

type Deployment = {
  name: string;
  branch: string;
};

function handMade(name: string): string {
  if (!name.startsWith(HAND_MADE_PREFIX)) {
    const problem = `"${name}" isn't a clone made by hand: their names start "${HAND_MADE_PREFIX}"`;

    throw new Error(problem);
  }

  return checkedName(name);
}

function deploymentOf(kind: string, value: string): Deployment {
  if (kind === "preview") {
    const name = previewName(value);

    return {
      name,
      branch: value,
    };
  }

  if (kind === "clone") {
    const name = handMade(value);

    return {
      name,
      branch: DEFAULTS.branch,
    };
  }

  if (kind === "main") {
    const name = checkedName(MAIN_SITE);

    return {
      name,
      branch: DEFAULTS.branch,
    };
  }

  if (kind === "previews") {
    const name = checkedName(PREVIEWS_SITE);

    return {
      name,
      branch: DEFAULTS.branch,
    };
  }

  throw new Error("Say preview <branch>, clone <name>, main or previews");
}

function namesOf(deployment: Deployment) {
  const stack = prefixOf(deployment.name);

  return {
    NAME: deployment.name,
    BRANCH: deployment.branch,
    STACK: stack,
    FIREWALL_STACK: firewallStackName(stack),
    PREVIEWS_STACK: prefixOf(PREVIEWS_SITE),
    DOMAIN: websiteDomain(deployment.name),
    APP_REGION,
  };
}

const [kind = "", value = ""] = process.argv.slice(2);

try {
  const deployment = deploymentOf(kind, value);
  const names = namesOf(deployment);
  const text = shellAssignments(names);

  console.log(text);
} catch (error) {
  const problem = String(error);

  console.error(problem);
  process.exitCode = 1;
}
