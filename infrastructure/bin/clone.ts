import { App } from "aws-cdk-lib";

import { createClone, createPreview } from "../lib/clone.js";
import { cloneSettings } from "../lib/settings/clone-settings.js";
import { checkSettingNames } from "../lib/settings/name-checks.js";
import { withSavedSettings } from "../lib/settings/saved-settings.js";

const app = new App();
const context = app.node.getAllContext();
const given = Object.keys(context);
const account = process.env.CDK_DEFAULT_ACCOUNT;

function fromCdk(key: string): string | undefined {
  return app.node.tryGetContext(key);
}

const read = withSavedSettings(fromCdk);

checkSettingNames(given);

const settings = cloneSettings(read, account);

if (settings.preview === "") {
  createClone(app, settings);
} else {
  createPreview(app, settings);
}
