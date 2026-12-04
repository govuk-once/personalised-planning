import { ADDRESS, DEFAULTS, PREVIEW, type SettingKey } from "./defaults.js";
import { checkedAddress, checkedName } from "./name-checks.js";
import { prefixOf } from "./names.js";
import { checkedPreview, type Preview } from "./preview-kinds.js";
import { checkSettings } from "./setting-checks.js";

export type CloneSettings = typeof DEFAULTS & {
  name: string;
  address: string;
  prefix: string;
  account: string;
  preview: Preview;
};

export type ReadSetting = (key: string) => string | undefined;

function withOverrides(read: ReadSetting): typeof DEFAULTS {
  const keys = Object.keys(DEFAULTS) as SettingKey[];

  function settingOf(key: SettingKey): [SettingKey, string] {
    const override = read(key);
    const value = override ?? DEFAULTS[key];

    return [key, value];
  }

  const entries = keys.map(settingOf);
  const settings = Object.fromEntries(entries) as typeof DEFAULTS;

  checkSettings(settings);

  return settings;
}

export function cloneSettings(
  read: ReadSetting,
  account: string | undefined,
): CloneSettings {
  const requested = read("name");
  const name = checkedName(requested);

  if (!account) {
    throw new Error("No AWS account: load credentials before running cdk");
  }

  const settings = withOverrides(read);
  const prefix = prefixOf(name);
  const requestedAddress = read(ADDRESS) ?? name;
  const address = checkedAddress(name, requestedAddress);
  const requestedPreview = read(PREVIEW);
  const preview = checkedPreview(name, requestedPreview);

  return {
    ...settings,
    name,
    address,
    prefix,
    account,
    preview,
  };
}
